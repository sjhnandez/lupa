import * as fc from 'fast-check';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { CATALOGS, CATEGORIES, queryContext, specCatalog, type DatasetId } from '@/data/catalog';
import { generateRange, type Transaction } from '@/data/generator/generate';
import { ensureDays } from '@/data/materialize';
import { createDb } from '@/db/client';
import { runMigrations } from '@/db/migrate';
import { runQuery } from '@/db/run-query';
import { transactions } from '@/db/schema';
import { seedCatalog } from '@/db/seed';

import { createAppDatabase, startPostgres, type TestDatabase } from '../../test/helpers/postgres';
import { querySpecArb } from '../../test/helpers/spec-arbitrary';

import { compile, compileStats } from './compile';
import { addDays } from './dates';
import { execute, executeStats } from './engine';
import { dataWindow } from './period';
import type { EngineResult } from './query';
import { METRICS, type Filters, type QuerySpec, type View } from './spec';
import { validateSpec } from './validate';

/**
 * M1's done-when criterion (plan 7.5): at least 500 random specs give identical results from
 * Postgres and from the reference engine, over the same generated window.
 */
const RUNS_PER_DATASET = 400;

/** Noon UTC, so both datasets are on this date. `co` is on the first day of a month and a year. */
const TODAY: Record<DatasetId, string> = { us: '2026-12-16', co: '2027-01-01' };
const MAX_AMOUNT: Record<DatasetId, number> = { us: 400, co: 800_000 };

let container: TestDatabase | undefined;
let pool: pg.Pool | undefined;
let edges: pg.Pool | undefined;

beforeAll(async () => {
  container = await startPostgres();
  const url = await createAppDatabase(container, 'lupa_compile');
  await runMigrations(url);
  const created = createDb(url, { max: 4 });
  pool = created.pool;
  await seedCatalog(created.db);
  for (const id of ['us', 'co'] as const) {
    await ensureDays(created.db, id, () => new Date(`${TODAY[id]}T12:00:00Z`));
  }
}, 120_000);

afterAll(async () => {
  await pool?.end();
  await edges?.end();
  await container?.stop();
});

const isEmpty = (result: EngineResult) =>
  result.kind === 'list' || result.kind === 'total'
    ? result.count === 0
    : result.kind === 'trend'
      ? result.buckets.every((b) => b.count === 0)
      : result.kind === 'breakdown'
        ? result.total.count === 0
        : result.total.current.count + result.total.previous.count === 0;

describe.each(['us', 'co'] as const)('SQL and the reference engine agree on %s', (id) => {
  const rows = (() => {
    const { from, to } = dataWindow(TODAY[id]);
    return generateRange(id, from, to);
  })();
  const answer = async (spec: QuerySpec, locale: 'en' | 'es' = 'en', page = 0) => {
    if (!pool) throw new Error('no database');
    const ctx = queryContext(id, TODAY[id], locale);
    return {
      fromSql: await runQuery(pool, compile(spec, ctx, { page })),
      fromEngine: execute(spec, ctx, rows, { page }),
    };
  };

  const statsFor = async ({ filters }: QuerySpec) => {
    if (!pool) throw new Error('no database');
    const ctx = queryContext(id, TODAY[id], 'en');
    return {
      fromSql: await runQuery(pool, compileStats(filters, ctx)),
      fromEngine: executeStats(filters, ctx, rows),
    };
  };

  it('on every view, metric, order and language, over all the data', async () => {
    const views: View[] = [];
    for (const by of ['date', 'amount', 'merchant'] as const) {
      for (const dir of ['asc', 'desc'] as const) views.push({ kind: 'list', sort: { by, dir } });
    }
    const lastMonth = { type: 'relative' as const, unit: 'month' as const, offset: -1 };
    for (const metric of METRICS) {
      views.push({ kind: 'total', metric });
      for (const bucket of ['day', 'week', 'month'] as const) {
        views.push({ kind: 'trend', metric, bucket });
      }
      for (const by of ['none', 'category', 'parent_category', 'merchant'] as const) {
        views.push({ kind: 'compare', metric, with: lastMonth, by });
      }
      for (const by of ['category', 'parent_category', 'merchant', 'account', 'weekday'] as const) {
        views.push({ kind: 'breakdown', metric, by });
        for (const sort of ['value_desc', 'value_asc', 'label'] as const) {
          views.push({ kind: 'breakdown', metric, by, sort, limit: 2 });
        }
      }
    }
    for (const view of views) {
      for (const locale of ['en', 'es'] as const) {
        const spec: QuerySpec = { v: 1, filters: { includeTransfers: true }, view };
        const { fromSql, fromEngine } = await answer(spec, locale);
        expect(fromSql, `${locale} ${JSON.stringify(view)}`).toEqual(fromEngine);
        expect(isEmpty(fromEngine)).toBe(false);
      }
    }
  }, 60_000);

  it(`on ${String(RUNS_PER_DATASET)} random specs`, async () => {
    const catalog = specCatalog(id);
    const descriptors = rows.map((r) => r.descriptor);
    const spec = querySpecArb({
      categories: CATEGORIES.map((c) => c.id),
      // The catalog's order is favourites first: these have the most rows.
      merchants: CATALOGS[id].merchants.slice(0, 60).map((m) => m.id),
      accounts: CATALOGS[id].accounts.map((a) => a.id),
      dates: { from: addDays(TODAY[id], -600), to: addDays(TODAY[id], 30) },
      maxAmount: MAX_AMOUNT[id],
      amounts: rows.slice(0, 200).map((r) => Math.abs(r.amountMinor) / 100),
      texts: [
        'a',
        'Ü',
        'ó',
        '%',
        '_',
        '\\',
        '*',
        '#',
        ...descriptors.slice(0, 40).map((d) => d.slice(0, 4).trim().toLowerCase()),
      ],
      filterPercent: 25,
    });
    let empty = 0;
    const kinds = new Set<string>();
    await fc.assert(
      fc.property(
        spec,
        fc.constantFrom('en' as const, 'es' as const),
        fc.constantFrom(0, 0, 0, 1, 7),
        async (candidate, locale, page) => {
          expect(validateSpec(candidate, catalog).ok).toBe(true);
          const { fromSql, fromEngine } = await answer(candidate, locale, page);
          expect(fromSql).toEqual(fromEngine);
          const stats = await statsFor(candidate);
          expect(stats.fromSql).toEqual(stats.fromEngine);
          if (isEmpty(fromEngine)) empty += 1;
          kinds.add(candidate.view.kind);
        },
      ),
      { numRuns: RUNS_PER_DATASET },
    );
    expect([...kinds].sort()).toEqual(['breakdown', 'compare', 'list', 'total', 'trend']);
    // Agreeing that nothing matches proves little: most specs must find transactions.
    expect(empty).toBeLessThan(RUNS_PER_DATASET * 0.5);
  }, 120_000);
});

/** A handful of rows whose right answers can be read off the page. */
describe('hand-made rows', () => {
  const ctx = queryContext('us', '2026-12-16', 'en');
  const row = (n: number, change: Partial<Transaction>): Transaction => ({
    id: `txn_us_20261201_${String(n).padStart(2, '0')}`,
    datasetId: 'us',
    accountId: 'us_credit',
    postedOn: '2026-12-01',
    merchantId: 'us_heb',
    descriptor: 'PLAIN',
    amountMinor: -100,
    categoryId: 'groceries',
    kind: 'purchase',
    refTxnId: null,
    ...change,
  });
  const ROWS = [
    // Averages 100.5 and 101: equal once rounded, so the key decides, and us_costco comes first.
    row(1, { merchantId: 'us_costco', amountMinor: -100 }),
    row(2, { merchantId: 'us_costco', amountMinor: -101 }),
    row(3, { merchantId: 'us_heb', amountMinor: -101 }),
    // LIKE's special characters, as text.
    row(4, { descriptor: '50% OFF_SALE', categoryId: 'clothing', amountMinor: -5000 }),
    row(5, { descriptor: '50X OFFXSALE', categoryId: 'clothing', amountMinor: -5001 }),
    row(6, { descriptor: 'BACK\\SLASH', categoryId: 'clothing', amountMinor: -1 }),
    // A transfer, a refund, and rows on the first and last days of the window and just outside.
    row(7, {
      kind: 'transfer',
      categoryId: 'card_payment',
      merchantId: 'us_card_payment',
      amountMinor: -70000,
    }),
    row(8, { kind: 'refund', categoryId: 'refunds', amountMinor: 4000 }),
    row(9, { id: 'txn_us_20250616_01', postedOn: '2025-06-16', amountMinor: -7 }),
    row(10, { id: 'txn_us_20250615_01', postedOn: '2025-06-15', amountMinor: -9 }),
    row(11, { id: 'txn_us_20261215_01', postedOn: '2026-12-15', amountMinor: -11 }),
    row(12, { id: 'txn_us_20261216_01', postedOn: '2026-12-16', amountMinor: -13 }),
  ];
  const both = async (filters: Filters, view: View) => {
    if (!edges) throw new Error('no database');
    const spec: QuerySpec = { v: 1, filters, view };
    const fromSql = await runQuery(edges, compile(spec, ctx));
    expect(fromSql).toEqual(execute(spec, ctx, ROWS));
    return fromSql;
  };
  const idsFor = async (filters: Filters) => {
    const result = await both(filters, { kind: 'list' });
    return result.kind === 'list' ? result.rows.map((r) => r.id.slice(-11)) : [];
  };

  beforeAll(async () => {
    if (!container) throw new Error('no container');
    const url = await createAppDatabase(container, 'lupa_edges');
    await runMigrations(url);
    const created = createDb(url, { max: 1 });
    edges = created.pool;
    await seedCatalog(created.db);
    await created.db.insert(transactions).values(ROWS);
  }, 60_000);

  it('breaks ties between rounded averages by key', async () => {
    const result = await both(
      {
        categories: { include: ['groceries'] },
        period: { type: 'range', from: '2026-12-01', to: '2026-12-01' },
      },
      { kind: 'breakdown', metric: 'avg', by: 'merchant' },
    );
    expect(result).toMatchObject({
      items: [
        { key: 'us_costco', value: 101, count: 2 },
        { key: 'us_heb', value: 101, count: 1 },
      ],
      other: null,
    });
  });

  it('takes %, _ and \\ literally in text, in any case and with accents', async () => {
    expect(await idsFor({ text: '50% off' })).toEqual(['20261201_04']);
    expect(await idsFor({ text: 'off_s' })).toEqual(['20261201_04']);
    expect(await idsFor({ text: 'back\\slash' })).toEqual(['20261201_06']);
    expect(await idsFor({ text: 'SÁLE' })).toEqual(['20261201_05', '20261201_04']);
  });

  it('includes both amount bounds', async () => {
    expect(await idsFor({ amount: { min: 50, max: 50.01 } })).toEqual([
      '20261201_05',
      '20261201_04',
    ]);
    expect(await idsFor({ amount: { min: 50.001 } })).toEqual(['20261201_05']);
    expect(await idsFor({ amount: { min: 40, max: 50.009 } })).toEqual([
      '20261201_08',
      '20261201_04',
    ]);
  });

  it('leaves transfers out unless they are asked for, by flag, kind or category', async () => {
    const transfer = '20261201_07';
    expect(await idsFor({})).not.toContain(transfer);
    expect(await idsFor({ includeTransfers: true })).toContain(transfer);
    expect(await idsFor({ kinds: ['transfer'] })).toEqual([transfer]);
    expect(await idsFor({ categories: { include: ['transfers'] } })).toEqual([transfer]);
    expect(await idsFor({ merchants: { include: ['us_card_payment'] } })).toEqual([transfer]);
  });

  it('covers exactly the days with data', async () => {
    const ids = await idsFor({});
    expect(ids).toContain('20250616_01');
    expect(ids).toContain('20261215_01');
    expect(ids).not.toContain('20250615_01');
    expect(ids).not.toContain('20261216_01');
  });

  it('answers a period with no data days with nothing, in every view', async () => {
    const period = { type: 'range' as const, from: '2026-12-16' };
    const none = { value: null, count: 0 };
    expect(await both({ period }, { kind: 'list' })).toMatchObject({
      range: null,
      rows: [],
      count: 0,
    });
    expect(await both({ period }, { kind: 'total', metric: 'avg' })).toEqual({
      kind: 'total',
      range: null,
      ...none,
    });
    expect(await both({ period }, { kind: 'trend', metric: 'sum', bucket: 'day' })).toMatchObject({
      buckets: [],
    });
    expect(
      await both({ period }, { kind: 'breakdown', metric: 'max', by: 'account' }),
    ).toMatchObject({
      items: [],
      other: null,
      total: none,
    });
    expect(
      await both({ period }, { kind: 'compare', metric: 'max', with: period, by: 'merchant' }),
    ).toMatchObject({ items: [], total: { current: none, previous: none } });
  });
});
