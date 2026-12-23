import { describe, expect, it } from 'vitest';

import { describeDataset, queryContext } from '@/data/catalog';

import { answer } from '../../test/helpers/answers';

import { execute, executeStats } from './engine';
import type { QueryTransaction } from './query';
import { buildResult, changeBetween, isEmpty, type ViewResult } from './result';
import type { Filters, QuerySpec, View } from './spec';

const TODAY = '2026-12-16';
let next = 0;
const txn = (
  postedOn: string,
  amountMinor: number,
  change: Partial<QueryTransaction> = {},
): QueryTransaction => ({
  id: `t${String((next += 1)).padStart(3, '0')}`,
  datasetId: 'us',
  accountId: 'us_credit',
  postedOn,
  merchantId: 'us_heb',
  descriptor: 'H-E-B',
  amountMinor,
  categoryId: 'groceries',
  kind: 'purchase',
  refTxnId: null,
  ...change,
});
const ROWS = [
  txn('2026-10-10', -3000),
  txn('2026-11-03', -1000),
  txn('2026-11-04', -3000, { categoryId: 'coffee', merchantId: 'us_starbucks' }),
  txn('2026-11-20', -9900),
  txn('2026-12-02', -5000),
  txn('2026-12-05', -1000, { categoryId: 'coffee', merchantId: 'us_starbucks' }),
  txn('2026-12-11', 20000, { kind: 'income', categoryId: 'salary', merchantId: 'us_employer' }),
];
const thisMonth = { type: 'relative' as const, unit: 'month' as const, offset: 0, toDate: true };
const lastMonth = { type: 'relative' as const, unit: 'month' as const, offset: -1 };

const result = (filters: Filters, view: View, locale: 'en' | 'es' = 'en', rows = ROWS) =>
  answer('us', TODAY, locale, { v: 1, filters, view } satisfies QuerySpec, rows).result;
const viewOf = <K extends ViewResult['kind']>(kind: K, ...args: Parameters<typeof result>) => {
  const { view } = result(...args);
  if (view.kind !== kind) throw new Error(`Got a ${view.kind}`);
  return view as Extract<ViewResult, { kind: K }>;
};

describe('the stat tiles', () => {
  it('count money out, money in and transactions, against the aligned previous period', () => {
    const { stats } = result({ period: thisMonth }, { kind: 'list' });
    expect(stats).toEqual({
      outMinor: 6000,
      inMinor: 20000,
      count: 3,
      days: expect.objectContaining({ from: '2026-12-01', to: '2026-12-15' }) as object,
      previous: {
        outMinor: 4000, // the 20th is past the 15 days compared
        inMinor: 0,
        count: 2,
        days: expect.objectContaining({
          from: '2026-11-01',
          to: '2026-11-15',
          label: 'Nov 1 – 15, 2026',
        }) as object,
        change: {
          outMinor: { absolute: 2000, relative: 0.5 },
          inMinor: { absolute: 20000, relative: null },
          count: { absolute: 1, relative: 0.5 },
        },
      },
    });
  });

  it('have no previous period for a range, for all dates, or when the data doesn’t cover it', () => {
    const previous = (filters: Filters) => result(filters, { kind: 'list' }).stats.previous;
    expect(previous({})).toBeNull();
    expect(previous({ period: { type: 'range', from: '2026-12-01' } })).toBeNull();
    expect(
      previous({ period: { type: 'relative', unit: 'year', offset: 0, toDate: true } }),
    ).toBeNull();
    expect(previous({ period: { type: 'last_n_days', n: 1 } })).toBeNull(); // today: no data yet
    expect(previous({ period: lastMonth })).toMatchObject({ outMinor: 3000 });
  });
});

describe('buildResult', () => {
  it('names the rows of a list and counts its pages inside the limit', () => {
    const list = viewOf('list', {}, { kind: 'list', limit: 2 }, 'es');
    expect(list.rows[0]).toMatchObject({ category: 'Salario', account: 'Tarjeta de crédito' });
    expect(list).toMatchObject({ page: 0, pages: 1, count: 7, sumMinor: 42900 });
    const many = Array.from({ length: 120 }, () => txn('2026-12-01', -100));
    expect(viewOf('list', {}, { kind: 'list' }, 'en', many).pages).toBe(3);
    expect(viewOf('list', {}, { kind: 'list', limit: 60 }, 'en', many).pages).toBe(2);
    expect(viewOf('list', {}, { kind: 'list' }, 'en', []).pages).toBe(0);
  });

  it('shares out sums and counts, "Other" included, but not averages', () => {
    const out: Filters = { direction: 'out' };
    const sum = viewOf(
      'breakdown',
      out,
      { kind: 'breakdown', metric: 'sum', by: 'category', limit: 1 },
      'es',
    );
    expect(sum).toMatchObject({
      unit: 'money',
      items: [{ key: 'groceries', label: 'Mercado', value: 18900 }],
      other: { label: 'Otros', groups: 1, value: 4000 },
      total: { value: 22900, count: 6 },
    });
    const view: View = { kind: 'breakdown', metric: 'sum', by: 'category', limit: 1 };
    expect(viewOf('breakdown', out, view, 'en').other?.label).toBe('Other');
    expect(sum.items[0]?.share).toBeCloseTo(18900 / 22900);
    expect(sum.other?.share).toBeCloseTo(4000 / 22900);
    const count = viewOf('breakdown', out, { kind: 'breakdown', metric: 'count', by: 'weekday' });
    expect(count.unit).toBe('count');
    expect(count.items.map((i) => i.label)).toEqual(['Tuesday', 'Wednesday', 'Friday', 'Saturday']);
    expect(count.items.reduce((n, i) => n + (i.share ?? 0), 0)).toBeCloseTo(1);
    const avg = viewOf('breakdown', out, { kind: 'breakdown', metric: 'avg', by: 'merchant' });
    expect(avg.items.map((i) => [i.label, i.share])).toEqual([
      ['H-E-B', null],
      ['Starbucks', null],
    ]);
  });

  it('marks buckets the period only partly covers, and averages the whole ones', () => {
    const period = { type: 'range' as const, from: '2026-10-05', to: '2026-12-31' };
    const trend = viewOf(
      'trend',
      { period, direction: 'out' },
      { kind: 'trend', metric: 'sum', bucket: 'month' },
    );
    expect(trend.buckets.map((b) => [b.label, b.value, b.partial])).toEqual([
      ['October', 3000, true],
      ['November', 13900, false],
      ['December', 6000, true],
    ]);
    expect(trend.average).toBe(13900);
    const short = { type: 'range' as const, from: '2026-12-02', to: '2026-12-11' };
    expect(
      viewOf(
        'trend',
        { period: short, direction: 'out' },
        { kind: 'trend', metric: 'sum', bucket: 'month' },
      ).average,
    ).toBe(6000);
    const counts = viewOf(
      'trend',
      { period: lastMonth },
      { kind: 'trend', metric: 'count', bucket: 'day' },
    );
    expect(counts.average).toBe(0.1); // 3 over 30 days
  });

  it('does not call a bucket partial when it ends with the period', () => {
    const trend = viewOf(
      'trend',
      { period: lastMonth },
      { kind: 'trend', metric: 'avg', bucket: 'month' },
    );
    expect(trend.buckets.map((b) => b.partial)).toEqual([false]);
  });

  it('averages money to a whole minor unit', () => {
    const rows = [txn('2026-10-10', -1000), txn('2026-11-10', -1001)];
    const period = { type: 'range' as const, from: '2026-10-01', to: '2026-11-30' };
    const view: View = { kind: 'trend', metric: 'sum', bucket: 'month' };
    expect(viewOf('trend', { period }, view, 'en', rows).average).toBe(1001);
  });

  it('names accounts in the reader’s language', () => {
    const view: View = { kind: 'breakdown', metric: 'sum', by: 'account' };
    expect(viewOf('breakdown', {}, view, 'es').items[0]?.label).toBe('Tarjeta de crédito');
  });

  it('gives an empty trend no average', () => {
    const none = { type: 'last_n_days' as const, n: 1 };
    expect(result({ period: none }, { kind: 'trend', metric: 'sum', bucket: 'day' })).toMatchObject(
      {
        days: null,
        view: { buckets: [], average: null },
      },
    );
  });

  it('compares values, with changes in both directions and in each group', () => {
    const compare = viewOf(
      'compare',
      { direction: 'out', period: thisMonth },
      { kind: 'compare', metric: 'sum', with: lastMonth, by: 'category' },
    );
    expect(compare).toMatchObject({
      inProgress: true,
      partial: false,
      currentDays: { from: '2026-12-01', to: '2026-12-15' },
      previousDays: { from: '2026-11-01', to: '2026-11-15' },
      current: { value: 6000 },
      previous: { value: 4000 },
      change: { absolute: 2000, relative: 0.5 },
      items: [
        { label: 'Groceries', change: { absolute: 4000, relative: 4 } },
        { label: 'Coffee', change: { absolute: -2000 } },
      ],
      other: null,
    });
    const plain = viewOf('compare', {}, { kind: 'compare', metric: 'sum', with: lastMonth });
    expect(plain.items).toBeNull();
  });

  it('compares nothing with a period that has no data', () => {
    const april = (year: number) => ({
      type: 'range' as const,
      from: `${String(year)}-04-01`,
      to: `${String(year)}-04-30`,
    });
    const rows = [txn('2026-04-10', -5000)];
    const view: View = { kind: 'compare', metric: 'sum', with: april(2025), by: 'category' };
    expect(viewOf('compare', { period: april(2026) }, view, 'en', rows)).toMatchObject({
      partial: true,
      previousDays: null,
      current: { value: 5000, count: 1 },
      previous: { value: null, count: 0 },
      change: null,
      items: [{ label: 'Groceries', previous: { value: null }, change: null }],
    });
    const reversed: View = { ...view, with: april(2026) };
    expect(viewOf('compare', { period: april(2025) }, reversed, 'en', rows)).toMatchObject({
      partial: true,
      current: { value: null },
      previous: { value: 5000 },
      change: null,
    });
  });

  it('keeps the tiles’ own days when the comparison is cut shorter', () => {
    const view: View = { kind: 'compare', metric: 'sum', with: thisMonth };
    const { days, stats, view: compare } = result({ period: lastMonth }, view);
    expect(days).toMatchObject({ from: '2026-11-01', to: '2026-11-15' });
    expect(stats.days).toMatchObject({ from: '2026-11-01', to: '2026-11-30' });
    expect(stats.outMinor).toBe(13900);
    expect(compare).toMatchObject({ current: { value: 4000 }, inProgress: true, aligned: true });
  });

  it('is in progress without being aligned when both periods contain today', () => {
    const week = { type: 'relative' as const, unit: 'week' as const, offset: 0, toDate: true };
    expect(
      result({ period: week }, { kind: 'compare', metric: 'sum', with: thisMonth }).view,
    ).toMatchObject({ inProgress: true, aligned: false, partial: false });
  });

  it('says when one side of a comparison starts before the data', () => {
    const year = { type: 'relative' as const, unit: 'year' as const, offset: 0, toDate: true };
    const compare = viewOf(
      'compare',
      { period: year },
      { kind: 'compare', metric: 'sum', with: { ...year, offset: -1, toDate: false } },
    );
    expect(compare).toMatchObject({ partial: true, previousDays: { truncated: true } });
    const lastYear = { ...year, offset: -1, toDate: false };
    const reversed = viewOf(
      'compare',
      { period: lastYear },
      { kind: 'compare', metric: 'sum', with: { ...lastMonth, offset: -2 } },
    );
    expect(reversed).toMatchObject({ partial: true, currentDays: { truncated: true } });
  });
});

describe('buildResult: mistakes', () => {
  it('refuses a result of another view', () => {
    const ctx = queryContext('us', TODAY, 'en');
    const total: QuerySpec = { v: 1, filters: {}, view: { kind: 'total', metric: 'sum' } };
    const list: QuerySpec = { v: 1, filters: {}, view: { kind: 'list' } };
    const stats = executeStats({}, ctx, ROWS);
    expect(() =>
      buildResult(total, execute(list, ctx, ROWS), stats, 'en', describeDataset('us')),
    ).toThrow("A list result can't answer a total view.");
  });
});

describe('isEmpty', () => {
  const total: View = { kind: 'total', metric: 'sum' };
  const compare: View = { kind: 'compare', metric: 'sum', with: lastMonth };

  it('is when nothing matches', () => {
    expect(isEmpty(result({ period: thisMonth }, total))).toBe(false);
    expect(isEmpty(result({ period: thisMonth, text: 'nothing like this' }, total))).toBe(true);
    expect(isEmpty(result({ period: thisMonth, text: 'nothing like this' }, compare))).toBe(true);
  });

  it('is not when only the other side of a comparison has something', () => {
    const rows = [txn('2026-11-03', -1000)];
    expect(isEmpty(result({ period: thisMonth }, total, 'en', rows))).toBe(true);
    expect(isEmpty(result({ period: thisMonth }, compare, 'en', rows))).toBe(false);
  });
});

describe('changeBetween', () => {
  it('has no ratio of zero, and nothing to say without both values', () => {
    expect(changeBetween(50, 200)).toEqual({ absolute: -150, relative: -0.75 });
    expect(changeBetween(50, 0)).toEqual({ absolute: 50, relative: null });
    expect(changeBetween(0, 0)).toEqual({ absolute: 0, relative: null });
    expect(changeBetween(null, 5)).toBeNull();
    expect(changeBetween(5, null)).toBeNull();
  });
});
