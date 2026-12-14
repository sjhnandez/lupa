import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { CATALOGS, CATEGORIES, DATASET_IDS } from '@/data/catalog';

import { startPostgres, type TestDatabase } from '../../test/helpers/postgres';

import { createDb } from './client';
import { runMigrations } from './migrate';
import { seedCatalog } from './seed';

const TABLES = [
  'accounts',
  'ai_budget',
  'ai_cache',
  'ai_requests',
  'categories',
  'datasets',
  'materialized_days',
  'merchants',
  'rate_limits',
  'transactions',
];
const DATA_TABLES = ['datasets', 'accounts', 'categories', 'merchants', 'transactions'];
const BOOKKEEPING_TABLES = TABLES.filter((t) => !DATA_TABLES.includes(t));
const MERCHANT_COUNT = DATASET_IDS.reduce((n, id) => n + CATALOGS[id].merchants.length, 0);

let container: TestDatabase;
let appUrl: string;
let app: pg.Pool;

/** Runs one statement as lupa_reader inside a transaction that is always rolled back. */
async function asReader(statement: string): Promise<pg.QueryResult> {
  const client = await app.connect();
  try {
    await client.query('BEGIN');
    await client.query('SET LOCAL ROLE lupa_reader');
    return await client.query(statement);
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
}

async function count(table: string): Promise<number> {
  const { rows } = await app.query<{ n: string }>(`SELECT count(*) AS n FROM ${table}`);
  return Number(rows[0]?.n);
}

beforeAll(async () => {
  container = await startPostgres();
  // Like Neon: the app connects as a database owner with CREATEROLE, not as a superuser.
  const admin = new pg.Client({ connectionString: container.url });
  await admin.connect();
  await admin.query("CREATE ROLE lupa_app LOGIN CREATEROLE PASSWORD 'lupa-app-test-only'");
  await admin.query('CREATE DATABASE lupa_app OWNER lupa_app');
  await admin.end();
  const url = new URL(container.url);
  url.username = 'lupa_app';
  url.password = 'lupa-app-test-only';
  url.pathname = '/lupa_app';
  appUrl = url.toString();

  await runMigrations(appUrl);
  const { db, pool } = createDb(appUrl, { max: 1 });
  await seedCatalog(db);
  await pool.end();
  app = new pg.Pool({ connectionString: appUrl, max: 2 });
});

afterAll(async () => {
  await app.end();
  await container.stop();
});

describe('migrations', () => {
  it('create every table in plan 6.5', async () => {
    const { rows } = await app.query<{ table_name: string }>(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY 1",
    );
    expect(rows.map((r) => r.table_name)).toEqual(TABLES);
  });

  it('run once: applying them again changes nothing', async () => {
    await runMigrations(appUrl);
    const { rows } = await app.query<{ n: string }>(
      'SELECT count(*) AS n FROM drizzle.__drizzle_migrations',
    );
    expect(Number(rows[0]?.n)).toBe(3);
  });

  it('enable pg_trgm and index merchant search text with trigrams', async () => {
    const ext = await app.query("SELECT 1 FROM pg_extension WHERE extname = 'pg_trgm'");
    expect(ext.rowCount).toBe(1);
    const idx = await app.query<{ indexdef: string }>(
      "SELECT indexdef FROM pg_indexes WHERE indexname = 'merchants_search_text_trgm_idx'",
    );
    expect(idx.rows[0]?.indexdef).toMatch(/USING gin \(search_text gin_trgm_ops\)/);
  });
});

describe('seed', () => {
  it('writes the whole catalog', async () => {
    expect(await count('datasets')).toBe(2);
    expect(await count('accounts')).toBe(6);
    expect(await count('categories')).toBe(CATEGORIES.length);
    expect(await count('merchants')).toBe(MERCHANT_COUNT);
  });

  it('is idempotent and follows catalog edits', async () => {
    await app.query("UPDATE merchants SET name = 'stale' WHERE id = 'us_heb'");
    const { db, pool } = createDb(appUrl, { max: 1 });
    await seedCatalog(db);
    await pool.end();
    expect(await count('merchants')).toBe(MERCHANT_COUNT);
    const { rows } = await app.query<{ name: string }>(
      "SELECT name FROM merchants WHERE id = 'us_heb'",
    );
    expect(rows[0]?.name).toBe('H-E-B');
  });

  it('stores folded search text that trigram search can rank', async () => {
    const exito = await app.query<{ search_text: string }>(
      "SELECT search_text FROM merchants WHERE id = 'co_exito'",
    );
    expect(exito.rows[0]?.search_text).toContain('exito');
    const { rows } = await app.query<{ id: string }>(
      "SELECT id FROM merchants WHERE dataset_id = 'us' ORDER BY similarity(search_text, 'starbux') DESC LIMIT 1",
    );
    expect(rows[0]?.id).toBe('us_starbucks');
  });
});

describe('lupa_reader (plan 6.5)', () => {
  it.each(DATA_TABLES)('can read %s', async (table) => {
    await expect(asReader(`SELECT count(*) FROM ${table}`)).resolves.toBeDefined();
  });

  it.each([
    "INSERT INTO datasets (id, label_en, label_es, currency, region, time_zone, week_start) VALUES ('xx', 'x', 'x', 'XXX', 'XX', 'UTC', 'mon')",
    "UPDATE merchants SET name = 'x' WHERE id = 'us_heb'",
    "DELETE FROM accounts WHERE id = 'us_savings'",
    'TRUNCATE transactions',
  ])('cannot write: %s', async (statement) => {
    await expect(asReader(statement)).rejects.toMatchObject({ code: '42501' });
  });

  it.each(BOOKKEEPING_TABLES)("can't read %s", async (table) => {
    await expect(asReader(`SELECT count(*) FROM ${table}`)).rejects.toMatchObject({
      code: '42501',
    });
  });

  it("can't create tables", async () => {
    await expect(asReader('CREATE TABLE sneaky (id int)')).rejects.toMatchObject({
      code: '42501',
    });
  });
});
