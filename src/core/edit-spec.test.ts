import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { CATALOGS, CATEGORIES, PARENT_IDS, periodContext, specCatalog } from '@/data/catalog';

import { querySpecArb } from '../../test/helpers/spec-arbitrary';

import {
  categoryState,
  comparisonFor,
  comparisonKind,
  comparisonKinds,
  countFilters,
  defaultBucket,
  toggleCategory,
  withComparison,
  withFilters,
  widened,
  withoutFilters,
  withPeriod,
  withSort,
  withView,
} from './edit-spec';
import { resolvePeriod } from './period';
import { LIMITS } from './spec-values';
import type { Period, QuerySpec, View } from './spec';
import { validateSpec } from './validate';

const TODAY = '2026-12-16';
const ctx = periodContext('us', TODAY);
const parents = new Set<string>(PARENT_IDS);
const thisMonth: Period = { type: 'relative', unit: 'month', offset: 0, toDate: true };
const lastMonth: Period = { type: 'relative', unit: 'month', offset: -1 };
const spec = (filters: QuerySpec['filters'], view: View = { kind: 'list' }): QuerySpec => ({
  v: 1,
  filters,
  view,
});
const days = (period: Period) => {
  const { from, to } = resolvePeriod(period, ctx);
  return `${from} to ${to}`;
};

describe('withFilters', () => {
  const start = spec({ period: lastMonth, direction: 'out' });

  it('changes one filter and keeps the others', () => {
    expect(withFilters(start, { amount: { min: 5 } }).filters).toEqual({
      period: lastMonth,
      direction: 'out',
      amount: { min: 5 },
    });
    expect(start.filters).toEqual({ period: lastMonth, direction: 'out' });
  });

  it.each([
    [{ direction: undefined }],
    [{ direction: undefined, accounts: [] }],
    [{ direction: undefined, categories: { include: [] } }],
    [{ direction: undefined, amount: { min: undefined, max: undefined } }],
    [{ direction: undefined, merchants: { include: [], exclude: undefined } }],
  ])('drops what holds nothing: %j', (change) => {
    expect(withFilters(start, change).filters).toEqual({ period: lastMonth });
  });

  it('keeps false and 0, which do mean something', () => {
    expect(withFilters(start, { includeTransfers: false, amount: { min: 0 } }).filters).toEqual({
      ...start.filters,
      includeTransfers: false,
      amount: { min: 0 },
    });
  });

  it('keeps an exclusion when the inclusion goes', () => {
    const both = spec({ categories: { include: ['food'], exclude: ['rent'] } });
    expect(
      withFilters(both, { categories: { ...both.filters.categories, include: [] } }).filters,
    ).toEqual({ categories: { exclude: ['rent'] } });
  });
});

describe('countFilters', () => {
  it('counts the filters set', () => {
    expect(countFilters({})).toBe(0);
    expect(countFilters({ includeTransfers: false })).toBe(0);
    expect(countFilters({ includeTransfers: true })).toBe(1);
    expect(countFilters({ period: lastMonth, direction: 'out', accounts: ['us_credit'] })).toBe(3);
  });
});

describe('comparisonFor', () => {
  const range = (from: string, to: string): Period => ({ type: 'range', from, to });

  it.each<[string, Period, string, string]>([
    ['this month', thisMonth, '2026-11-01 to 2026-11-30', '2025-12-01 to 2025-12-31'],
    ['last month', lastMonth, '2026-10-01 to 2026-10-31', '2025-11-01 to 2025-11-30'],
    [
      'last 3 months',
      { type: 'relative', unit: 'month', offset: -2, span: 3, toDate: true },
      '2026-07-01 to 2026-09-30',
      '2025-10-01 to 2025-12-31',
    ],
    [
      'this year',
      { type: 'relative', unit: 'year', offset: 0, toDate: true },
      '2025-01-01 to 2025-12-31',
      '2025-01-01 to 2025-12-31',
    ],
    [
      'last week',
      { type: 'relative', unit: 'week', offset: -1 },
      '2026-11-29 to 2026-12-05',
      '2025-12-06 to 2025-12-12',
    ],
    [
      'past 30 days',
      { type: 'last_n_days', n: 30 },
      '2026-10-18 to 2026-11-16',
      '2025-11-17 to 2025-12-16',
    ],
    [
      'August',
      range('2026-08-01', '2026-08-31'),
      '2026-07-01 to 2026-07-31',
      '2025-08-01 to 2025-08-31',
    ],
    [
      'January and February',
      range('2026-01-01', '2026-02-28'),
      '2025-11-01 to 2025-12-31',
      '2025-01-01 to 2025-02-28',
    ],
    [
      'four months, across two years',
      range('2025-11-01', '2026-02-28'),
      '2025-07-01 to 2025-10-31',
      '2024-11-01 to 2025-02-28',
    ],
    [
      'the start of a month',
      range('2026-10-01', '2026-10-15'),
      '2026-09-16 to 2026-09-30',
      '2025-10-01 to 2025-10-15',
    ],
    [
      'ten days',
      range('2026-10-06', '2026-10-15'),
      '2026-09-26 to 2026-10-05',
      '2025-10-06 to 2025-10-15',
    ],
    [
      'a leap day',
      range('2024-02-29', '2024-02-29'),
      '2024-02-28 to 2024-02-28',
      '2023-02-28 to 2023-02-28',
    ],
    [
      'the oldest month a spec can name',
      { type: 'relative', unit: 'month', offset: -24 },
      '2024-11-01 to 2024-11-30',
      '2023-12-01 to 2023-12-31',
    ],
  ])('%s', (_, period, before, yearBefore) => {
    expect(days(comparisonFor(period, 'before', ctx))).toBe(before);
    expect(days(comparisonFor(period, 'yearBefore', ctx))).toBe(yearBefore);
  });

  it('writes last month as the preset does, so the URL is the same', () => {
    expect(comparisonFor(thisMonth, 'before', ctx)).toEqual(lastMonth);
  });

  it('stays relative up to the oldest month a spec can name', () => {
    const month = (offset: number): Period => ({ type: 'relative', unit: 'month', offset });
    const { min } = LIMITS.offset;
    expect(comparisonFor(month(min + 1), 'before', ctx)).toEqual(month(min));
    expect(comparisonFor(month(min), 'before', ctx).type).toBe('range');
    expect(comparisonFor(month(min + 12), 'yearBefore', ctx)).toEqual(month(min));
    expect(comparisonFor(month(min + 11), 'yearBefore', ctx).type).toBe('range');
  });

  it('is recognized by comparisonKind', () => {
    expect(comparisonKind(thisMonth, lastMonth, ctx)).toBe('before');
    expect(
      comparisonKind(thisMonth, { type: 'range', from: '2026-11-01', to: '2026-11-30' }, ctx),
    ).toBe('before');
    expect(comparisonKind(lastMonth, comparisonFor(lastMonth, 'yearBefore', ctx), ctx)).toBe(
      'yearBefore',
    );
    expect(comparisonKind(thisMonth, { type: 'last_n_days', n: 7 }, ctx)).toBeNull();
    expect(comparisonKind(undefined, lastMonth, ctx)).toBeNull();
  });
});

describe('withPeriod', () => {
  const compare = (other: Period) =>
    spec({ period: thisMonth }, { kind: 'compare', metric: 'sum', with: other });

  it('moves a comparison with the period before along', () => {
    const next = withPeriod(compare(lastMonth), lastMonth, ctx);
    expect(next.filters.period).toEqual(lastMonth);
    expect(next.view).toMatchObject({ with: { type: 'relative', unit: 'month', offset: -2 } });
  });

  it('leaves another comparison as it was', () => {
    const week: Period = { type: 'last_n_days', n: 7 };
    expect(withPeriod(compare(week), lastMonth, ctx).view).toMatchObject({ with: week });
  });

  it('can remove the period', () => {
    expect(withPeriod(spec({ period: thisMonth }), undefined, ctx).filters).toEqual({});
  });

  it('goes back to this month when a comparison loses its period', () => {
    const start = { ...compare(lastMonth), filters: { period: lastMonth, text: 'x' } };
    const next = withPeriod(start, undefined, ctx);
    expect(next.filters).toEqual({ period: thisMonth, text: 'x' });
    expect(next.view).toMatchObject({ with: lastMonth });
  });
});

describe('withoutFilters', () => {
  it('keeps the view, and a comparison keeps something to compare', () => {
    const total: View = { kind: 'total', metric: 'avg' };
    expect(withoutFilters(spec({ text: 'x', period: lastMonth }, total), ctx)).toEqual(
      spec({}, total),
    );
    const comparison: View = {
      kind: 'compare',
      metric: 'avg',
      with: { type: 'last_n_days', n: 7 },
      by: 'merchant',
    };
    expect(withoutFilters(spec({ text: 'x', period: lastMonth }, comparison), ctx)).toEqual(
      spec({ period: thisMonth }, { ...comparison, with: lastMonth }),
    );
  });
});

describe('widened', () => {
  const range = (from: string, to: string): Period => ({ type: 'range', from, to });

  it('goes to all dates at once, and keeps the other filters', () => {
    expect(widened(spec({ text: 'x', period: thisMonth }), ctx)).toEqual(spec({ text: 'x' }));
    expect(widened(spec({ period: range('2020-01-01', '2020-01-31') }), ctx)).toEqual(spec({}));
  });

  it('has nothing wider than all dates, or than a period with every day of data', () => {
    expect(widened(spec({ text: 'x' }), ctx)).toBeNull();
    expect(widened(spec({ period: { type: 'range', from: '2020-01-01' } }), ctx)).toBeNull();
    expect(widened(spec({ period: range('2020-01-01', '2026-11-16') }), ctx)).not.toBeNull();
    // Exactly the days with data, and one day less at either end.
    expect(widened(spec({ period: range('2025-06-16', '2026-12-15') }), ctx)).toBeNull();
    expect(widened(spec({ period: range('2025-06-17', '2026-12-15') }), ctx)).not.toBeNull();
    expect(widened(spec({ period: range('2025-06-16', '2026-12-14') }), ctx)).not.toBeNull();
  });

  it('gives a comparison the last 90 days and the 90 before', () => {
    const compare = (period: Period) =>
      spec(
        { period, text: 'x' },
        { kind: 'compare', metric: 'avg', with: lastMonth, by: 'merchant' },
      );
    const wide = spec(
      { period: { type: 'last_n_days', n: 90 }, text: 'x' },
      {
        kind: 'compare',
        metric: 'avg',
        with: comparisonFor({ type: 'last_n_days', n: 90 }, 'before', ctx),
        by: 'merchant',
      },
    );
    expect(widened(compare(thisMonth), ctx)).toEqual(wide);
    expect(widened(compare(lastMonth), ctx)).toEqual(wide);
    // As long already, or with days that the last 90 don't have.
    expect(widened(wide, ctx)).toBeNull();
    expect(widened(compare(range('2026-01-01', '2026-01-10')), ctx)).toBeNull();
    expect(widened(compare(range('2025-06-01', '2026-11-17')), ctx)).toBeNull();
  });
});

it('on the 1st, a comparison without a period is of last month, which has data', () => {
  const first = { ...ctx, today: '2026-12-01' };
  const start = spec({ text: 'x' }, { kind: 'compare', metric: 'sum', with: lastMonth });
  expect(withoutFilters(start, first)).toEqual(
    spec({ period: lastMonth }, {
      ...start.view,
      with: { type: 'relative', unit: 'month', offset: -2 },
    } as View),
  );
});

describe('withComparison', () => {
  it('compares with either, from all dates too', () => {
    const start = spec({}, { kind: 'compare', metric: 'sum', with: lastMonth });
    expect(withComparison(start, 'yearBefore', ctx)).toEqual(
      spec(
        { period: thisMonth },
        {
          kind: 'compare',
          metric: 'sum',
          with: { type: 'relative', unit: 'month', offset: -12 },
        },
      ),
    );
    const list = spec({});
    expect(withComparison(list, 'before', ctx)).toBe(list);
  });

  it('offers a year earlier only when it is another period', () => {
    expect(comparisonKinds(thisMonth, ctx)).toEqual(['before', 'yearBefore']);
    expect(comparisonKinds(undefined, ctx)).toEqual(['before', 'yearBefore']);
    const year: Period = { type: 'relative', unit: 'year', offset: 0, toDate: true };
    expect(comparisonKinds(year, ctx)).toEqual(['before']);
    const twelve: Period = { type: 'relative', unit: 'month', offset: -11, span: 12, toDate: true };
    expect(comparisonKinds(twelve, ctx)).toEqual(['before']);
  });
});

describe('defaultBucket', () => {
  it.each<[Period | undefined, string]>([
    [undefined, 'month'],
    [thisMonth, 'day'],
    [{ type: 'last_n_days', n: 31 }, 'day'],
    [{ type: 'last_n_days', n: 32 }, 'week'],
    [{ type: 'last_n_days', n: 184 }, 'week'],
    [{ type: 'last_n_days', n: 185 }, 'month'],
    [{ type: 'relative', unit: 'year', offset: 0, toDate: true }, 'month'],
  ])('%j is by %s', (period, bucket) => {
    expect(defaultBucket(period, ctx)).toBe(bucket);
  });
});

describe('withView', () => {
  const to = (from: QuerySpec, kind: View['kind']) => withView(from, kind, ctx, parents).view;

  it('keeps the metric and the grouping that still fit', () => {
    const merchants = spec(
      { period: lastMonth },
      { kind: 'breakdown', metric: 'avg', by: 'merchant', limit: 5 },
    );
    expect(to(merchants, 'total')).toEqual({ kind: 'total', metric: 'avg' });
    expect(to(merchants, 'trend')).toEqual({ kind: 'trend', metric: 'avg', bucket: 'day' });
    expect(to(merchants, 'list')).toEqual({ kind: 'list' });
    expect(to(merchants, 'compare')).toEqual({
      kind: 'compare',
      metric: 'avg',
      with: { type: 'relative', unit: 'month', offset: -2 },
      by: 'merchant',
    });
  });

  it('drops a grouping a comparison does not have', () => {
    const weekdays = spec({}, { kind: 'breakdown', metric: 'sum', by: 'weekday' });
    expect(to(weekdays, 'compare')).not.toHaveProperty('by');
  });

  it('breaks down by category, or by its children when one parent is chosen', () => {
    expect(to(spec({}), 'breakdown')).toMatchObject({ metric: 'sum', by: 'parent_category' });
    const only = (include: string[]) => to(spec({ categories: { include } }), 'breakdown');
    expect(only(['food'])).toMatchObject({ by: 'category' });
    expect(only(['coffee'])).toMatchObject({ by: 'parent_category' });
    expect(only(['food', 'transport'])).toMatchObject({ by: 'parent_category' });
  });

  it('compares this month with the last when there is no period', () => {
    const next = withView(spec({ direction: 'out' }), 'compare', ctx, parents);
    expect(next.filters).toEqual({ period: thisMonth, direction: 'out' });
    expect(next.view).toMatchObject({ with: lastMonth });
  });

  it('changes nothing for the view already on screen', () => {
    const trend = spec({}, { kind: 'trend', metric: 'sum', bucket: 'week' });
    expect(withView(trend, 'trend', ctx, parents)).toBe(trend);
  });
});

describe('withSort', () => {
  const list = (view: Omit<Extract<View, { kind: 'list' }>, 'kind'> = {}) =>
    spec({}, { kind: 'list', ...view });
  const sorted = (from: QuerySpec, by: 'date' | 'amount' | 'merchant') => withSort(from, by).view;

  it('starts each column the way people mean it, and then turns it around', () => {
    expect(sorted(list(), 'amount')).toEqual({ kind: 'list', sort: { by: 'amount', dir: 'desc' } });
    expect(sorted(list(), 'merchant')).toEqual({
      kind: 'list',
      sort: { by: 'merchant', dir: 'asc' },
    });
    expect(sorted(list(), 'date')).toEqual({ kind: 'list', sort: { by: 'date', dir: 'asc' } });
    expect(sorted(list({ sort: { by: 'amount', dir: 'desc' } }), 'amount')).toMatchObject({
      sort: { by: 'amount', dir: 'asc' },
    });
    expect(sorted(list({ sort: { by: 'merchant', dir: 'asc' } }), 'merchant')).toMatchObject({
      sort: { by: 'merchant', dir: 'desc' },
    });
  });

  it('writes the usual order as none, and keeps the limit', () => {
    const oldest = list({ sort: { by: 'date', dir: 'asc' }, limit: 25 });
    expect(sorted(oldest, 'date')).toEqual({ kind: 'list', limit: 25 });
    // Nothing is left behind as undefined.
    expect(sorted(list({ sort: { by: 'date', dir: 'asc' } }), 'date')).toStrictEqual({
      kind: 'list',
    });
  });

  it('leaves other views alone', () => {
    const total = spec({}, { kind: 'total', metric: 'sum' });
    expect(withSort(total, 'amount')).toBe(total);
  });
});

describe('categories', () => {
  const toggle = (chosen: string[], id: string) => toggleCategory(chosen, id, CATEGORIES);
  const food = ['groceries', 'restaurants', 'coffee', 'delivery', 'bars'];

  it('turns one on and off', () => {
    expect(toggle([], 'coffee')).toEqual(['coffee']);
    expect(toggle(['coffee'], 'coffee')).toEqual([]);
    expect(toggle([], 'food')).toEqual(['food']);
    expect(toggle(['food'], 'food')).toEqual([]);
  });

  it('puts a parent in the place of its children', () => {
    expect(toggle(['coffee', 'rent'], 'food')).toEqual(['food', 'rent']);
  });

  it('leaves the others when one child of a chosen parent goes', () => {
    expect(toggle(['food'], 'bars')).toEqual(food.filter((id) => id !== 'bars'));
  });

  it('becomes the parent when every child is chosen', () => {
    expect(toggle(food.slice(0, 4), 'bars')).toEqual(['food']);
  });

  it('says what is chosen, through the parent too', () => {
    const state = (chosen: string[], id: string) => categoryState(chosen, id, CATEGORIES);
    expect(state(['food'], 'food')).toBe('on');
    expect(state(['food'], 'coffee')).toBe('on');
    expect(state(['coffee'], 'food')).toBe('some');
    expect(state(['coffee'], 'bars')).toBe('off');
    expect(state([], 'food')).toBe('off');
  });

  it('is undone by a second toggle, from any choice', async () => {
    const ids = CATEGORIES.map((c) => c.id);
    await fc.assert(
      fc.property(fc.array(fc.constantFrom(...ids)), fc.constantFrom(...ids), (steps, id) => {
        const chosen = steps.reduce<string[]>(toggle, []);
        const covered = (choice: string[]) =>
          CATEGORIES.filter(
            (c) => c.parentId !== null && categoryState(choice, c.id, CATEGORIES) === 'on',
          ).map((c) => c.id);
        const before = new Set(covered(chosen));
        const after = new Set(covered(toggle(chosen, id)));
        const own = CATEGORIES.filter((c) => c.id === id || c.parentId === id)
          .filter((c) => c.parentId !== null)
          .map((c) => c.id);
        const on = categoryState(chosen, id, CATEGORIES) === 'on';
        // Only this category and its children change, and all of them the same way.
        for (const child of own) expect(after.has(child)).toBe(!on);
        for (const other of before) if (!own.includes(other)) expect(after.has(other)).toBe(true);
        for (const other of after) if (!own.includes(other)) expect(before.has(other)).toBe(true);
      }),
    );
  });
});

it('every edit of a valid spec is a valid spec', async () => {
  const catalog = specCatalog('us');
  const period = fc.constantFrom<Period>(
    thisMonth,
    lastMonth,
    { type: 'last_n_days', n: 548 },
    { type: 'relative', unit: 'week', offset: -24, span: 3 },
    { type: 'range', from: '2024-02-29' },
  );
  await fc.assert(
    fc.property(
      querySpecArb({
        categories: CATEGORIES.map((c) => c.id),
        merchants: CATALOGS.us.merchants.slice(0, 60).map((m) => m.id),
        accounts: CATALOGS.us.accounts.map((a) => a.id),
        filterPercent: 30,
      }),
      period,
      fc.constantFrom<View['kind']>('list', 'total', 'breakdown', 'trend', 'compare'),
      (start, newPeriod, kind) => {
        for (const next of [
          withPeriod(start, newPeriod, ctx),
          withPeriod(start, undefined, ctx),
          withView(start, kind, ctx, parents),
          withoutFilters(start, ctx),
          widened(start, ctx) ?? start,
          withSort(start, 'merchant'),
          withComparison(start, 'yearBefore', ctx),
          withFilters(start, { categories: { include: [] }, accounts: [] }),
        ]) {
          const result = validateSpec(next, catalog);
          expect(result.ok ? [] : result.errors).toEqual([]);
        }
      },
    ),
    { numRuns: 300 },
  );
});
