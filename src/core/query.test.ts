import { describe, expect, it } from 'vitest';

import { queryContext } from '@/data/catalog';

import {
  amountBounds,
  combine,
  comparedRanges,
  coveredRange,
  groupSort,
  MAX_PAGE,
  measure,
  pageBounds,
  statRanges,
  transfersIncluded,
} from './query';
import type { Filters, Period } from './spec';

const ctx = queryContext('us', '2026-12-16', 'en'); // data: 2025-06-16 to 2026-12-15

describe('coveredRange', () => {
  it('is every day with data when there is no period', () => {
    expect(coveredRange(undefined, ctx)).toEqual({
      from: '2025-06-16',
      to: '2026-12-15',
      truncated: false,
    });
  });

  it.each<[string, Period, object | null]>([
    [
      'stops at yesterday',
      { type: 'last_n_days', n: 3 },
      { from: '2026-12-14', to: '2026-12-15', truncated: false },
    ],
    [
      'says when the period starts before the data',
      { type: 'relative', unit: 'year', offset: -1 },
      { from: '2025-06-16', to: '2025-12-31', truncated: true },
    ],
    ['is null for today alone', { type: 'last_n_days', n: 1 }, null],
    ['is null before the data', { type: 'range', from: '2025-01-01', to: '2025-06-15' }, null],
    [
      'keeps the first day with data',
      { type: 'range', from: '2025-01-01', to: '2025-06-16' },
      { from: '2025-06-16', to: '2025-06-16', truncated: true },
    ],
  ])('%s', (_, period, range) => {
    expect(coveredRange(period, ctx)).toEqual(range);
  });
});

describe('comparedRanges', () => {
  const thisYear: Period = { type: 'relative', unit: 'year', offset: 0, toDate: true };
  const lastYear: Period = { type: 'relative', unit: 'year', offset: -1 };

  it('aligns the two periods, then cuts them to the data', () => {
    expect(comparedRanges(thisYear, lastYear, ctx)).toEqual({
      main: { from: '2026-01-01', to: '2026-12-15', truncated: false },
      comparison: { from: '2025-06-16', to: '2025-12-15', truncated: true },
      inProgress: true,
      shortened: 'comparison',
    });
  });

  it('compares every day with data when the spec has no period', () => {
    expect(comparedRanges(undefined, lastYear, ctx)).toEqual({
      main: { from: '2025-06-16', to: '2026-12-15', truncated: false },
      comparison: { from: '2025-06-16', to: '2025-12-31', truncated: true },
      inProgress: false,
      shortened: null,
    });
  });

  it('is in progress when the spec has no period and the other period contains today', () => {
    const thisMonth: Period = { type: 'relative', unit: 'month', offset: 0, toDate: true };
    expect(comparedRanges(undefined, thisMonth, ctx)).toMatchObject({
      comparison: { from: '2026-12-01', to: '2026-12-15' },
      inProgress: true,
    });
  });

  it('is in progress from the first day of the other period to its last', () => {
    const inProgress = (from: string, to: string) =>
      comparedRanges(undefined, { type: 'range', from, to }, ctx).inProgress;
    expect(inProgress('2026-12-16', '2026-12-20')).toBe(true);
    expect(inProgress('2026-12-17', '2026-12-20')).toBe(false);
    expect(inProgress('2026-12-10', '2026-12-16')).toBe(true);
    expect(inProgress('2026-12-10', '2026-12-15')).toBe(false);
  });

  it('has no ranges on the first day of the period in progress', () => {
    const first = queryContext('us', '2027-01-01', 'en');
    expect(comparedRanges(thisYear, lastYear, first)).toMatchObject({
      main: null,
      comparison: null,
    });
  });
});

describe('statRanges (plan 7.6)', () => {
  it.each<[string, Period, object, object]>([
    [
      'this month, cut to the days both have',
      { type: 'relative', unit: 'month', offset: 0, toDate: true },
      { from: '2026-12-01', to: '2026-12-15' },
      { from: '2026-11-01', to: '2026-11-15' },
    ],
    [
      'whole past months',
      { type: 'relative', unit: 'month', offset: -1 },
      { from: '2026-11-01', to: '2026-11-30' },
      { from: '2026-10-01', to: '2026-10-31' },
    ],
    [
      'the past 7 days, of which today has no data yet',
      { type: 'last_n_days', n: 7 },
      { from: '2026-12-10', to: '2026-12-15' },
      { from: '2026-12-03', to: '2026-12-08' },
    ],
  ])('compares %s', (_, period, main, comparison) => {
    const { range, compared } = statRanges(period, ctx);
    expect(range).toMatchObject(main);
    expect(compared).toMatchObject({ main, comparison });
  });

  it('compares nothing for a range or all the data', () => {
    expect(statRanges(undefined, ctx)).toMatchObject({ compared: null });
    expect(statRanges({ type: 'range', from: '2026-08-01' }, ctx)).toMatchObject({
      range: { from: '2026-08-01', to: '2026-12-15' },
      compared: null,
    });
  });
});

describe('transfersIncluded (plan 5)', () => {
  it.each<[string, Filters, boolean]>([
    ['nothing said', {}, false],
    ['the flag off', { includeTransfers: false }, false],
    ['the flag on', { includeTransfers: true }, true],
    ['the kind named', { kinds: ['fee', 'transfer'] }, true],
    ['other kinds named', { kinds: ['fee'] }, false],
    ['the parent category', { categories: { include: ['transfers'] } }, true],
    ['a child category', { categories: { include: ['food', 'card_payment'] } }, true],
    ['other categories', { categories: { include: ['food'] } }, false],
    ['a merchant that only has transfers', { merchants: { include: ['us_card_payment'] } }, true],
    ['other merchants', { merchants: { include: ['us_heb'] } }, false],
    ['such a merchant excluded', { merchants: { exclude: ['us_card_payment'] } }, false],
    ['the category excluded', { categories: { exclude: ['transfers'] } }, false],
  ])('%s', (_, filters, included) => {
    expect(transfersIncluded(filters, ctx)).toBe(included);
  });
});

describe('amountBounds', () => {
  it('turns inclusive major units into whole minor units', () => {
    expect(amountBounds(undefined)).toEqual({});
    expect(amountBounds({ min: 25 })).toEqual({ min: 2500 });
    expect(amountBounds({ max: 25.5 })).toEqual({ max: 2550 });
    expect(amountBounds({ min: 0, max: 1e12 })).toEqual({ min: 0, max: 1e14 });
  });

  it('is exact where binary fractions are not', () => {
    expect(1.1 * 100).toBeGreaterThan(110);
    expect(amountBounds({ min: 1.1, max: 1.1 })).toEqual({ min: 110, max: 110 });
    expect(0.29 * 100).toBeLessThan(29);
    expect(amountBounds({ min: 0.29, max: 0.29 })).toEqual({ min: 29, max: 29 });
  });

  it('rounds a fraction of a cent inwards', () => {
    expect(amountBounds({ min: 9.991, max: 9.999 })).toEqual({ min: 1000, max: 999 });
  });
});

describe('measures', () => {
  const some = { count: 2, sumMinor: 201, maxMinor: 150 };
  const none = combine([]);

  it('reads each metric from an aggregate, rounding averages half up', () => {
    expect(measure('sum', some)).toEqual({ value: 201, count: 2 });
    expect(measure('count', some)).toEqual({ value: 2, count: 2 });
    expect(measure('avg', some)).toEqual({ value: 101, count: 2 });
    expect(measure('max', some)).toEqual({ value: 150, count: 2 });
  });

  it('has a sum and a count of zero, but no average or maximum, for nothing', () => {
    expect(measure('sum', none)).toEqual({ value: 0, count: 0 });
    expect(measure('count', none)).toEqual({ value: 0, count: 0 });
    expect(measure('avg', none)).toEqual({ value: null, count: 0 });
    expect(measure('max', none)).toEqual({ value: null, count: 0 });
  });

  it('combines aggregates, empty ones included', () => {
    const other = { count: 1, sumMinor: 300, maxMinor: 300 };
    expect(combine([some, none, other])).toEqual({ count: 3, sumMinor: 501, maxMinor: 300 });
    expect(combine([other, some])).toEqual({ count: 3, sumMinor: 501, maxMinor: 300 });
    expect(combine([none, some])).toEqual(some);
    expect(combine([none, none])).toEqual(none);
  });
});

describe('views', () => {
  it('sorts groups largest first, and an unlimited week in its own order', () => {
    const by = (view: object) =>
      groupSort({ kind: 'breakdown', metric: 'sum', by: 'weekday', ...view });
    expect(by({})).toBe('label');
    expect(by({ limit: 3 })).toBe('value_desc');
    expect(by({ sort: 'value_asc' })).toBe('value_asc');
    expect(by({ by: 'merchant' })).toBe('value_desc');
  });

  it('pages by 50, inside the limit', () => {
    expect(pageBounds(undefined, 0)).toEqual({ offset: 0, size: 50 });
    expect(pageBounds(undefined, 3)).toEqual({ offset: 150, size: 50 });
    expect(pageBounds(10, 0)).toEqual({ offset: 0, size: 10 });
    expect(pageBounds(60, 1)).toEqual({ offset: 50, size: 10 });
    expect(pageBounds(60, 2)).toEqual({ offset: 100, size: 0 });
    expect(pageBounds(undefined, MAX_PAGE)).toEqual({ offset: MAX_PAGE * 50, size: 50 });
    for (const page of [-1, 0.5, NaN, MAX_PAGE + 1, 1e20])
      expect(() => pageBounds(10, page)).toThrow(RangeError(`Not a page: ${String(page)}`));
  });
});
