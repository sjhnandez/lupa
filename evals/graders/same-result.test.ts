import { describe, expect, it } from 'vitest';

import type { Filters, QuerySpec, View } from '@/core/spec';

import { answer } from '../../test/helpers/answers';

import { diffSpecs, sameResult, type About } from './same-result';

const about: About = { dataset: 'us', today: '2026-11-18', locale: 'en' };
const spec = (filters: Filters, view: View): QuerySpec => ({ v: 1, filters, view });
const same = (a: QuerySpec, b: QuerySpec) => sameResult(a, b, about);

const lastMonth = { type: 'relative', unit: 'month', offset: -1 } as const;
const october = { type: 'range', from: '2026-10-01', to: '2026-10-31' } as const;
const september = { type: 'range', from: '2026-09-01', to: '2026-09-30' } as const;
const groceries: Filters = {
  period: lastMonth,
  categories: { include: ['groceries'] },
  direction: 'out',
};

describe('sameResult', () => {
  it('takes the same days written another way', () => {
    const total = { kind: 'total', metric: 'sum' } as const;
    expect(same(spec(groceries, total), spec({ ...groceries, period: october }, total))).toBe(true);
    expect(same(spec(groceries, total), spec({ ...groceries, period: september }, total))).toBe(
      false,
    );
  });

  it('tells views and metrics apart, even over the same transactions', () => {
    const sum = spec(groceries, { kind: 'total', metric: 'sum' });
    expect(same(sum, spec(groceries, { kind: 'list' }))).toBe(false);
    expect(same(sum, spec(groceries, { kind: 'total', metric: 'count' }))).toBe(false);
  });

  it('tells metrics apart when one transaction makes their values equal', () => {
    // The rent is one payment a month, so its sum, average and maximum are the same number.
    const rent: Filters = { period: lastMonth, categories: { include: ['rent'] } };
    expect(
      same(
        spec(rent, { kind: 'total', metric: 'sum' }),
        spec(rent, { kind: 'total', metric: 'max' }),
      ),
    ).toBe(false);
  });

  describe('of a list', () => {
    const newest = { by: 'date', dir: 'desc' } as const;
    const byAmount = { by: 'amount', dir: 'desc' } as const;

    it('minds the order only when a sort or a limit was asked for', () => {
      const plain = spec(groceries, { kind: 'list' });
      const sorted = spec(groceries, { kind: 'list', sort: byAmount });
      expect(same(plain, sorted)).toBe(true);
      expect(same(sorted, plain)).toBe(false);
      expect(same(spec(groceries, { kind: 'list', sort: newest }), plain)).toBe(true);
    });

    it('fails when the sort is flipped', () => {
      const largest = spec(groceries, { kind: 'list', sort: byAmount, limit: 5 });
      const smallest = spec(groceries, {
        kind: 'list',
        sort: { by: 'amount', dir: 'asc' },
        limit: 5,
      });
      expect(same(largest, smallest)).toBe(false);
    });

    it('compares every page, not the first 50', () => {
      const all = spec({}, { kind: 'list' });
      // The first page is the same: only transactions from the year before are missing.
      const thisYear = spec({ period: { type: 'range', from: '2026-01-01' } }, { kind: 'list' });
      expect(same(all, thisYear)).toBe(false);
      expect(same(all, all)).toBe(true);
    });
  });

  it('compares the groups of a breakdown with their values, and what is left in Other', () => {
    const out: Filters = { period: lastMonth, direction: 'out' };
    const by = (limit: number, filters = out) =>
      spec(filters, { kind: 'breakdown', metric: 'sum', by: 'category', limit });
    expect(same(by(5), by(5))).toBe(true);
    expect(same(by(5), by(6))).toBe(false);

    // Without the smallest category the top five are the same, and only Other changes.
    const { dataset, today, locale } = about;
    const { raw } = answer(dataset, today, locale, by(50));
    if (raw.kind !== 'breakdown') throw new Error('Not a breakdown.');
    expect(raw.items.length).toBeGreaterThan(6);
    const smallest = raw.items.at(-1)?.key ?? '';
    expect(same(by(5), by(5, { ...out, categories: { exclude: [smallest] } }))).toBe(false);
  });

  it('compares the buckets of a trend', () => {
    const year = { type: 'relative', unit: 'year', offset: 0, toDate: true } as const;
    const trend = (bucket: 'week' | 'month', direction: 'in' | 'out') =>
      spec({ period: year, direction }, { kind: 'trend', metric: 'sum', bucket });
    expect(same(trend('month', 'out'), trend('month', 'out'))).toBe(true);
    expect(same(trend('month', 'out'), trend('week', 'out'))).toBe(false);
    expect(same(trend('month', 'out'), trend('month', 'in'))).toBe(false);
  });

  it('compares both periods of a comparison, and every group', () => {
    const compare = (
      period: Filters['period'],
      other: NonNullable<Filters['period']>,
      by: 'none' | 'category',
    ) => spec({ period, direction: 'out' }, { kind: 'compare', metric: 'sum', with: other, by });
    const right = compare(lastMonth, { type: 'relative', unit: 'month', offset: -2 }, 'category');
    expect(same(right, compare(october, september, 'category'))).toBe(true);
    expect(same(right, compare(october, september, 'none'))).toBe(false);
    expect(same(right, compare(september, october, 'category'))).toBe(false);
  });
});

describe('diffSpecs', () => {
  it('is empty for the same query written another way', () => {
    const wordy = spec(
      {
        period: october,
        categories: { include: ['restaurants', 'groceries'] },
        direction: 'out',
        includeTransfers: false,
      },
      { kind: 'breakdown', metric: 'sum', by: 'merchant', sort: 'value_desc', limit: 10 },
    );
    const short = spec(
      {
        period: lastMonth,
        categories: { include: ['groceries', 'restaurants'] },
        direction: 'out',
      },
      { kind: 'breakdown', metric: 'sum', by: 'merchant' },
    );
    expect(diffSpecs(wordy, short, about)).toEqual([]);
  });

  it('names each field that parts, with periods as dates', () => {
    expect(
      diffSpecs(
        spec(groceries, { kind: 'list', limit: 5 }),
        spec({ period: september, amount: { min: 20 } }, { kind: 'total', metric: 'sum' }),
        about,
      ),
    ).toEqual([
      { field: 'view', expected: 'list', actual: 'total' },
      { field: 'view.sort', expected: 'date desc', actual: '—' },
      { field: 'view.limit', expected: '5', actual: '—' },
      { field: 'period', expected: '2026-10-01 – 2026-10-31', actual: '2026-09-01 – 2026-09-30' },
      { field: 'categories.include', expected: 'groceries', actual: '—' },
      { field: 'direction', expected: 'out', actual: 'both' },
      { field: 'amount.min', expected: '—', actual: '20' },
      { field: 'view.metric', expected: '—', actual: 'sum' },
    ]);
  });
});
