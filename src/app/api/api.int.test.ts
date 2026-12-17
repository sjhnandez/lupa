import { DrizzleQueryError } from 'drizzle-orm/errors';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { canonicalJson, encodeSpec } from '@/core/encode';
import { PAGE_SIZE } from '@/core/query';
import type { QuerySpec, View } from '@/core/spec';
import type { DatasetId } from '@/data/catalog';
import { ensureDaysThrottled, resetEnsureThrottle } from '@/data/materialize';
import { reserveBudget, settleBudget } from '@/db/ai-budget';
import { createDb, sharedDb } from '@/db/client';
import { runMigrations } from '@/db/migrate';
import { seedCatalog } from '@/db/seed';
import type { QueryAnswer } from '@/server/answer-query';

import { answer } from '../../../test/helpers/answers';
import {
  createAppDatabase,
  startPostgres,
  type TestDatabase,
} from '../../../test/helpers/postgres';

import { GET as health } from './health/route';
import { GET as merchants } from './merchants/route';
import { GET as query } from './query/route';

vi.mock('@/data/materialize', async (original) => {
  const actual = await original<typeof import('@/data/materialize')>();
  return { ...actual, ensureDaysThrottled: vi.fn(actual.ensureDaysThrottled) };
});

/**
 * The read routes (plan 7.7) on a migrated and seeded database with no transactions: the first
 * query fills the window in, as it would after a missed cron.
 */
const TODAY = '2026-11-18';
let container: TestDatabase | undefined;

beforeAll(async () => {
  container = await startPostgres();
  const url = await createAppDatabase(container, 'lupa_api');
  await runMigrations(url);
  const { db, pool } = createDb(url, { max: 1 });
  await seedCatalog(db);
  await pool.end();

  vi.stubEnv('VERCEL', undefined);
  vi.stubEnv('DATABASE_URL', url);
  vi.stubEnv('AI_IMPL', 'fake');
  for (const name of ['AI_ENABLED', 'AI_BUDGET_DAILY_USD', 'AI_BUDGET_MONTHLY_USD']) {
    vi.stubEnv(name, undefined);
  }
  vi.stubEnv('LUPA_TODAY', TODAY);
  vi.stubEnv('LUPA_ALLOW_TODAY_OVERRIDE', '1');
}, 120_000);

afterAll(async () => {
  await sharedDb().$client.end();
  vi.unstubAllEnvs();
  await container?.stop();
});

const call = (
  route: (request: Request) => Promise<Response>,
  params: Record<string, string>,
): Promise<Response> =>
  route(new Request(`https://lupa.example/api/x?${new URLSearchParams(params).toString()}`));

/** What a value looks like once it has been through JSON. */
const asJson = (value: unknown): unknown => JSON.parse(JSON.stringify(value));
const base64Url = (value: unknown) =>
  Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)).toString('base64url');

const lastMonth = { type: 'relative', unit: 'month', offset: -1 } as const;
const spec = (view: View, filters: QuerySpec['filters'] = {}): QuerySpec => ({
  v: 1,
  filters,
  view,
});

describe('GET /api/query', () => {
  const ask = async (ds: DatasetId, s: QuerySpec, more: Record<string, string> = {}) => {
    const response = await call(query, { ds, s: encodeSpec(s), ...more });
    const body = await response.text();
    expect(response.status, body).toBe(200);
    return JSON.parse(body) as QueryAnswer;
  };

  it('fills in the missing days before it answers', async () => {
    const count = async () => {
      const { rows } = await sharedDb().$client.query<{ n: number }>(
        "select count(*)::int as n from materialized_days where dataset_id = 'us'",
      );
      return rows[0]?.n;
    };
    expect(await count()).toBe(0);
    const { result, upToDate } = await ask('us', spec({ kind: 'total', metric: 'count' }));
    expect(await count()).toBe(548);
    expect(result.days).toMatchObject({ from: '2025-05-19', to: '2026-11-17' });
    expect(result.stats.count).toBeGreaterThan(2000);
    expect(upToDate).toBe(true);
  });

  it.each<[string, View]>([
    ['list', { kind: 'list', sort: { by: 'amount', dir: 'desc' }, limit: 20 }],
    ['total', { kind: 'total', metric: 'avg' }],
    ['breakdown', { kind: 'breakdown', metric: 'sum', by: 'category', limit: 4 }],
    ['trend', { kind: 'trend', metric: 'sum', bucket: 'week' }],
    ['compare', { kind: 'compare', metric: 'sum', with: lastMonth, by: 'merchant', limit: 3 }],
  ])('answers a %s as the reference engine does, in each language', async (_, view) => {
    const period = { type: 'relative', unit: 'month', offset: 0 } as const;
    for (const ds of ['us', 'co'] as const) {
      for (const locale of ['en', 'es'] as const) {
        const asked = spec(view, { period, direction: 'out' });
        const { result } = await ask(ds, asked, { locale });
        expect(result).toEqual(asJson(answer(ds, TODAY, locale, asked).result));
      }
    }
  });

  it('labels in English unless asked otherwise', async () => {
    const asked = spec({ kind: 'breakdown', metric: 'sum', by: 'parent_category', limit: 1 });
    expect(await ask('co', asked)).toEqual(await ask('co', asked, { locale: 'en' }));
    expect((await ask('co', asked)).result.view).toMatchObject({ other: { label: 'Other' } });
  });

  it('returns the statement behind the view, with its values as parameters', async () => {
    const { sql } = await ask('us', spec({ kind: 'list' }, { text: "o'r_1" }));
    expect(sql.text).toMatch(/^(select|with) /);
    expect(sql.text).not.toContain("o'r");
    expect(sql.params).toContain('us');
    expect(sql.params).toContain("%o'r\\_1%");
  });

  it('pages through a list', async () => {
    const list = spec({ kind: 'list' });
    const rows = async (page?: string) => {
      const { view } = (await ask('us', list, page === undefined ? {} : { page })).result;
      if (view.kind !== 'list') throw new Error(`a ${view.kind}`);
      return { page: view.page, ids: view.rows.map((row) => row.id) };
    };
    const [first, second] = [await rows(), await rows('1')];
    expect(first.page).toBe(0);
    expect(first).toEqual(await rows('0'));
    expect(second.page).toBe(1);
    expect(new Set([...first.ids, ...second.ids]).size).toBe(2 * PAGE_SIZE);
    expect((await rows('1000')).ids).toEqual([]);
  });

  it('may be kept by the CDN for a minute', async () => {
    const response = await call(query, {
      ds: 'us',
      s: encodeSpec(spec({ kind: 'total', metric: 'sum' })),
    });
    expect(response.headers.get('cache-control')).toBe('public, max-age=0, s-maxage=60');
  });

  const good = encodeSpec(spec({ kind: 'list' }));
  it.each<[string, Record<string, string>, string[]]>([
    ['no parameters', {}, ['ds', 's']],
    ['a dataset that does not exist', { ds: 'mx', s: good }, ['ds']],
    ['an empty spec', { ds: 'us', s: '' }, ['s']],
    ['another language', { ds: 'us', s: good, locale: 'fr' }, ['locale']],
    ['a page past the last', { ds: 'us', s: good, page: '1001' }, ['page']],
    ['a page that is no number', { ds: 'us', s: good, page: '1e2' }, ['page']],
    ['a negative page', { ds: 'us', s: good, page: '-1' }, ['page']],
  ])('refuses %s', async (_, params, paths) => {
    const response = await call(query, params);
    expect(response.status).toBe(400);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const body = (await response.json()) as { error: string; details: { path: string }[] };
    expect(body.error).toBe('invalid_request');
    expect(body.details.map((d) => d.path)).toEqual(paths);
  });

  it.each<[string, string, { code: string; path: string }]>([
    ['text that is not base64url', 'a+b/c=', { code: 'invalid_spec', path: '' }],
    ['a spec over 4 KB', base64Url('x'.repeat(4097)), { code: 'too_large', path: '' }],
    [
      'a view that does not exist',
      base64Url({ v: 1, filters: {}, view: { kind: 'pie' } }),
      { code: 'invalid_spec', path: 'view.kind' },
    ],
    [
      "another dataset's merchant",
      base64Url(spec({ kind: 'list' }, { merchants: { include: ['co_exito'] } })),
      { code: 'unknown_merchant', path: 'filters.merchants.include.0' },
    ],
    [
      'a range that ends before it starts',
      base64Url(
        spec({ kind: 'list' }, { period: { type: 'range', from: '2026-02-01', to: '2026-01-01' } }),
      ),
      { code: 'date_order', path: 'filters.period' },
    ],
  ])('refuses %s, saying where', async (_, s, problem) => {
    const response = await call(query, { ds: 'us', s });
    expect(response.status).toBe(400);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toMatchObject({ error: 'invalid_spec', details: [problem] });
  });

  describe('when something fails', () => {
    beforeEach(() => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
    });
    afterEach(() => {
      vi.mocked(console.error).mockRestore();
    });

    const asked = spec({ kind: 'total', metric: 'sum' });
    /** Today's answer, marked as maybe incomplete, and kept by no cache. */
    const expectUnsureAnswer = async (response: Response) => {
      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe('no-store');
      const body = (await response.json()) as QueryAnswer;
      expect(body.upToDate).toBe(false);
      expect(body.result).toEqual(asJson(answer('us', TODAY, 'en', asked).result));
    };

    it('answers from the days it has when adding the missing ones fails, and logs why', async () => {
      vi.mocked(ensureDaysThrottled).mockRejectedValueOnce(
        new DrizzleQueryError(
          'insert into "transactions" values ($1)',
          ['x'],
          new Error('disk full'),
        ),
      );
      await expectUnsureAnswer(await call(query, { ds: 'us', s: encodeSpec(asked) }));
      expect(console.error).toHaveBeenCalledExactlyOnceWith(
        'Materializing us before a query failed: disk full',
      );
    });

    it('answers from the days it has while another process rebuilds them', async () => {
      const other = createDb(process.env.DATABASE_URL ?? '', { max: 1 });
      const rebuilding = await other.pool.connect();
      try {
        await rebuilding.query(
          "begin; select pg_advisory_xact_lock(hashtext('lupa:materialize:us'))",
        );
        resetEnsureThrottle();
        await expectUnsureAnswer(await call(query, { ds: 'us', s: encodeSpec(asked) }));
        expect(console.error).toHaveBeenCalledExactlyOnceWith(
          'Materializing us before a query failed: no answer in 4000 ms',
        );
      } finally {
        await rebuilding.query('rollback');
        rebuilding.release();
        await other.pool.end();
      }
      const response = await call(query, { ds: 'us', s: encodeSpec(asked) });
      expect(((await response.json()) as QueryAnswer).upToDate).toBe(true);
    });

    it('answers 504 when Postgres stops the query at the time limit', async () => {
      const admin = createDb(process.env.DATABASE_URL ?? '', { max: 1 });
      const locked = await admin.pool.connect();
      try {
        // Holds up every reader of the table until the 2-second limit.
        await locked.query('begin; lock table transactions in access exclusive mode');
        const response = await call(query, { ds: 'us', s: good });
        expect(response.status).toBe(504);
        expect(response.headers.get('cache-control')).toBe('no-store');
        expect(await response.json()).toEqual({ error: 'query_timeout' });
      } finally {
        await locked.query('rollback');
        locked.release();
        await admin.pool.end();
      }
      expect((await call(query, { ds: 'us', s: good })).status).toBe(200);
    });
  });

  it('gives equal answers for equal specs, whatever the order of their keys', async () => {
    const asked = spec({ kind: 'total', metric: 'sum' }, { period: lastMonth, direction: 'out' });
    const reordered = JSON.stringify({ view: asked.view, filters: asked.filters, v: 1 });
    expect(reordered).not.toBe(canonicalJson(asked));
    const response = await call(query, { ds: 'us', s: base64Url(reordered) });
    expect(await response.json()).toEqual(await ask('us', asked));
  });
});

describe('GET /api/merchants', () => {
  it('finds merchants by a misspelling, for an hour', async () => {
    const response = await call(merchants, { ds: 'us', q: ' Starbux ' });
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('public, max-age=0, s-maxage=3600');
    expect(await response.json()).toEqual({
      merchants: [
        {
          id: 'us_starbucks',
          name: 'Starbucks',
          categoryId: 'coffee',
          match: 'similar',
          score: 0.5,
        },
      ],
    });
  });

  it('answers an empty list when nothing is close', async () => {
    const response = await call(merchants, { ds: 'co', q: '%' });
    expect(await response.json()).toEqual({ merchants: [] });
  });

  it.each<[string, Record<string, string>, string[]]>([
    ['no parameters', {}, ['ds', 'q']],
    ['only spaces', { ds: 'us', q: '  ' }, ['q']],
    ['more than 40 characters', { ds: 'us', q: 'x'.repeat(41) }, ['q']],
  ])('refuses %s', async (_, params, paths) => {
    const response = await call(merchants, params);
    expect(response.status).toBe(400);
    const body = (await response.json()) as { error: string; details: { path: string }[] };
    expect(body.error).toBe('invalid_request');
    expect(body.details.map((d) => d.path)).toEqual(paths);
  });

  it('accepts exactly 40 characters', async () => {
    expect((await call(merchants, { ds: 'us', q: 'x'.repeat(40) })).status).toBe(200);
  });
});

describe('GET /api/health', () => {
  const spend = async (usd: number) => {
    const caps = { dayUsd: 0.5, monthUsd: 5 };
    const reserved = await reserveBudget(sharedDb(), usd, caps, new Date());
    if (!reserved.ok) throw new Error('no room');
    return reserved;
  };

  it('is 200 when the database answers', async () => {
    const response = await health();
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({
      status: 'ok',
      database: 'ok',
      ai: { implementation: 'fake', configured: true, enabled: false },
      budget: 'available',
    });
  });

  it('says when the AI budget is used up, which is no reason to be down', async () => {
    const { reservation } = await spend(0.49);
    const response = await health();
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: 'ok', budget: 'day_exhausted' });
    await settleBudget(sharedDb(), reservation, 5);
    expect(await (await health()).json()).toMatchObject({ budget: 'month_exhausted' });
  });

  it('does not know the budget when a cap makes no sense, and logs it', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.stubEnv('AI_BUDGET_DAILY_USD', 'a lot');
    const response = await health();
    vi.stubEnv('AI_BUDGET_DAILY_USD', undefined);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: 'ok', budget: 'unknown' });
    expect(log).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('AI_BUDGET_DAILY_USD'));
    log.mockRestore();
  });
});
