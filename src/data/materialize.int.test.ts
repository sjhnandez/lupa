import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createDb, type Db } from '@/db/client';
import { runMigrations } from '@/db/migrate';
import { applyRetention } from '@/db/retention';
import { seedCatalog } from '@/db/seed';

import { createAppDatabase, startPostgres, type TestDatabase } from '../../test/helpers/postgres';

import { addDays } from './generator/dates';
import { GENERATOR_VERSION, generateRange } from './generator/generate';
import { ensureDays, windowFor } from './materialize';

const NOW = new Date('2026-12-14T18:00:00Z'); // 12:00 in Austin, 13:00 in Barranquilla
const DAY_MS = 86_400_000;

let container: TestDatabase | undefined;
let url: string;
let handles: { db: Db; pool: pg.Pool }[] = [];

function db(): Db {
  const handle = createDb(url, { max: 2 });
  handles.push(handle);
  return handle.db;
}

async function query<R extends pg.QueryResultRow>(text: string): Promise<R[]> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    return (await client.query<R>(text)).rows;
  } finally {
    await client.end();
  }
}

async function stored(datasetId: string) {
  const [row] = await query<{
    days: string;
    rows: string;
    distinct_ids: string;
    first: string;
    last: string;
  }>(
    `SELECT (SELECT count(*) FROM materialized_days WHERE dataset_id = '${datasetId}') AS days,
            count(*) AS rows, count(DISTINCT id) AS distinct_ids,
            min(posted_on)::text AS first, max(posted_on)::text AS last
       FROM transactions WHERE dataset_id = '${datasetId}'`,
  );
  return {
    days: Number(row?.days),
    rows: Number(row?.rows),
    distinctIds: Number(row?.distinct_ids),
    first: row?.first,
    last: row?.last,
  };
}

beforeAll(async () => {
  container = await startPostgres();
  url = await createAppDatabase(container, 'lupa_materialize');
  await runMigrations(url);
  await seedCatalog(db());
});

afterAll(async () => {
  try {
    await Promise.all(handles.map((h) => h.pool.end()));
    handles = [];
  } finally {
    await container?.stop();
  }
});

describe('ensureDays (plan 6.6)', () => {
  it('fills the 548-day window with exactly the generated rows', async () => {
    const { from, to } = windowFor('us', NOW);
    const result = await ensureDays(db(), 'us', () => NOW);
    const expected = generateRange('us', from, to);
    expect(result).toEqual({
      datasetId: 'us',
      from,
      to,
      insertedDays: 548,
      insertedRows: expected.length,
      deletedDays: 0,
      rebuilt: false,
      skipped: null,
    });
    expect(await stored('us')).toEqual({
      days: 548,
      rows: expected.length,
      distinctIds: expected.length,
      first: from,
      last: to,
    });
    const versions = await query<{ v: number }>(
      "SELECT DISTINCT generator_version AS v FROM materialized_days WHERE dataset_id = 'us'",
    );
    expect(versions).toEqual([{ v: GENERATOR_VERSION }]);
  });

  it('is idempotent', async () => {
    const before = await stored('us');
    const result = await ensureDays(db(), 'us', () => NOW);
    expect(result).toMatchObject({
      insertedDays: 0,
      insertedRows: 0,
      deletedDays: 0,
      rebuilt: false,
    });
    expect(await stored('us')).toEqual(before);
  });

  it('lets concurrent callers take turns: no duplicates, one of them inserts', async () => {
    const results = await Promise.all([1, 2, 3].map(() => ensureDays(db(), 'co', () => NOW)));
    expect(results.map((r) => r.insertedDays).sort((a, b) => a - b)).toEqual([0, 0, 548]);
    const { from, to } = windowFor('co', NOW);
    const expected = generateRange('co', from, to).length;
    expect(await stored('co')).toMatchObject({ days: 548, rows: expected, distinctIds: expected });
  });

  it('moves with the days: adds the new yesterday and drops the day that left', async () => {
    const tomorrow = new Date(NOW.getTime() + DAY_MS);
    const { from, to } = windowFor('us', tomorrow);
    const result = await ensureDays(db(), 'us', () => tomorrow);
    expect(result).toMatchObject({ insertedDays: 1, deletedDays: 1, rebuilt: false });
    const after = await stored('us');
    expect(after).toMatchObject({ days: 548, first: from, last: to });
    expect(after.rows).toBe(generateRange('us', from, to).length);
    const gone = await query(
      `SELECT 1 FROM transactions WHERE dataset_id = 'us' AND posted_on < '${from}'`,
    );
    expect(gone).toHaveLength(0);
  });

  it('writes nothing for a caller whose clock is behind the stored window', async () => {
    const before = await stored('us');
    const result = await ensureDays(db(), 'us', () => NOW);
    expect(result).toMatchObject({ skipped: 'newer-window', insertedDays: 0, deletedDays: 0 });
    expect(await stored('us')).toEqual(before);
  });

  it('writes nothing over days from a newer generator version', async () => {
    const day = windowFor('co', NOW).to;
    await query(
      `UPDATE materialized_days SET generator_version = ${String(GENERATOR_VERSION + 1)} WHERE dataset_id = 'co' AND day = '${day}'`,
    );
    const before = await stored('co');
    const later = new Date(NOW.getTime() + DAY_MS);
    expect(await ensureDays(db(), 'co', () => later)).toMatchObject({
      skipped: 'newer-version',
      insertedDays: 0,
    });
    expect(await stored('co')).toEqual(before);
    await query(
      `UPDATE materialized_days SET generator_version = ${String(GENERATOR_VERSION)} WHERE dataset_id = 'co'`,
    );
  });

  it('replaces rows left on a day that has no materialized_days entry', async () => {
    const { to } = windowFor('co', NOW);
    const day = addDays(to, -10);
    await query(`DELETE FROM materialized_days WHERE dataset_id = 'co' AND day = '${day}'`);
    await query(
      `UPDATE transactions SET amount_minor = -1 WHERE dataset_id = 'co' AND posted_on = '${day}'`,
    );
    const expected = generateRange('co', day, day);
    const result = await ensureDays(db(), 'co', () => NOW);
    expect(result).toMatchObject({ insertedDays: 1, insertedRows: expected.length, skipped: null });
    const rows = await query<{ amount_minor: string }>(
      `SELECT amount_minor FROM transactions WHERE dataset_id = 'co' AND posted_on = '${day}' ORDER BY id`,
    );
    expect(rows.map((r) => Number(r.amount_minor))).toEqual(expected.map((r) => r.amountMinor));
  });

  it('rebuilds the whole window when a day came from another generator version', async () => {
    const at = new Date(NOW.getTime() + DAY_MS);
    const { from, to } = windowFor('us', at);
    await query(
      `UPDATE materialized_days SET generator_version = 0 WHERE dataset_id = 'us' AND day = '${addDays(to, -3)}'`,
    );
    await query(
      `DELETE FROM transactions WHERE dataset_id = 'us' AND posted_on = '${addDays(to, -3)}'`,
    );
    const result = await ensureDays(db(), 'us', () => at);
    expect(result).toMatchObject({ insertedDays: 548, deletedDays: 548, rebuilt: true });
    const expected = generateRange('us', from, to).length;
    expect(await stored('us')).toMatchObject({ days: 548, rows: expected, distinctIds: expected });
  });
});

describe('applyRetention', () => {
  it('deletes old request logs, expired cache entries and old rate-limit buckets only', async () => {
    const at = (days: number) => new Date(NOW.getTime() + days * DAY_MS).toISOString();
    await query(`INSERT INTO ai_requests (created_at, route, source, locale) VALUES
      ('${at(-31)}', 'ask', 'live', 'en'), ('${at(-29)}', 'ask', 'live', 'es')`);
    await query(`INSERT INTO ai_cache (key, route, payload, expires_at) VALUES
      ('old', 'ask', '{}', '${at(-0.01)}'), ('fresh', 'ask', '{}', '${at(1)}')`);
    await query(`INSERT INTO rate_limits (key, bucket, count) VALUES
      ('ip', 'd:20261211', 4), ('ip', 'h:2026121123', 1), ('ip', 'd:20261212', 2),
      ('ip', 'h:2026121309', 1), ('ip', 'd:20261214', 1)`);

    expect(await applyRetention(db(), NOW)).toEqual({ aiRequests: 1, aiCache: 1, rateLimits: 2 });
    expect(await query('SELECT locale FROM ai_requests')).toEqual([{ locale: 'es' }]);
    expect(await query('SELECT key FROM ai_cache')).toEqual([{ key: 'fresh' }]);
    expect(
      (await query<{ bucket: string }>('SELECT bucket FROM rate_limits ORDER BY bucket')).map(
        (r) => r.bucket,
      ),
    ).toEqual(['d:20261212', 'd:20261214', 'h:2026121309']);
  });
});
