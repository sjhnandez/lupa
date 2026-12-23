import { describe, expect, it } from 'vitest';

import { queryContext } from '@/data/catalog';

import { execute, executeStats } from './engine';
import type { QueryTransaction } from './query';
import type { Filters, QuerySpec, View } from './spec';

/** Wednesday. Data: 2025-06-16 to 2026-12-15. */
const us = queryContext('us', '2026-12-16', 'en');

type Change = Partial<QueryTransaction>;
let next = 0;
const txn = (postedOn: string, amountMinor: number, change: Change = {}): QueryTransaction => {
  next += 1;
  return {
    id: `t${String(next).padStart(2, '0')}`,
    datasetId: 'us',
    accountId: 'us_credit',
    postedOn,
    merchantId: 'us_heb',
    descriptor: 'H-E-B #123 AUSTIN TX',
    amountMinor,
    categoryId: 'groceries',
    kind: 'purchase',
    refTxnId: null,
    ...change,
  };
};
const coffee = { merchantId: 'us_starbucks', categoryId: 'coffee', descriptor: 'STARBUCKS 55' };
const ROWS = [
  txn('2026-11-02', -3000), // t01, a Monday
  txn('2026-11-20', -9000), // t02, after the 15th, so past the aligned stretch
  txn('2026-11-07', -500, coffee), // t03, a Saturday
  txn('2026-12-01', -4000), // t04, a Tuesday
  txn('2026-12-05', -700, coffee), // t05, a Saturday
  txn('2026-12-06', -600, { ...coffee, accountId: 'us_checking' }), // t06, a Sunday
  txn('2026-12-06', 4000, { kind: 'refund', categoryId: 'refunds', refTxnId: 't04' }), // t07
  txn('2026-12-11', 245000, {
    kind: 'income',
    categoryId: 'salary',
    merchantId: 'us_employer',
    accountId: 'us_checking',
  }), // t08
  txn('2026-12-15', -90000, {
    kind: 'transfer',
    categoryId: 'card_payment',
    accountId: 'us_checking',
  }), // t09
  txn('2026-12-16', -100), // t10, today: no data yet
  txn('2026-12-05', -999, { datasetId: 'co' }), // t11, another dataset
];

const run = (filters: Filters, view: View, options = {}, ctx = us) =>
  execute({ v: 1, filters, view } satisfies QuerySpec, ctx, ROWS, options);
const list = (filters: Filters, view: Partial<Extract<View, { kind: 'list' }>> = {}) => {
  const result = run(filters, { kind: 'list', ...view });
  return result.kind === 'list' ? result.rows.map((r) => r.id) : [];
};

describe('execute: filters', () => {
  it.each<[string, Filters, string[]]>([
    [
      'nothing: no transfers, no other dataset, no today',
      {},
      ['t08', 't07', 't06', 't05', 't04', 't02', 't03', 't01'],
    ],
    [
      'a period',
      { period: { type: 'range', from: '2026-11-07', to: '2026-12-01' } },
      ['t04', 't02', 't03'],
    ],
    [
      'a parent category',
      { categories: { include: ['food'] } },
      ['t06', 't05', 't04', 't02', 't03', 't01'],
    ],
    ['a child category', { categories: { include: ['coffee'] } }, ['t06', 't05', 't03']],
    [
      'a parent less a child',
      { categories: { include: ['food'], exclude: ['coffee'] } },
      ['t04', 't02', 't01'],
    ],
    ['an excluded parent', { categories: { exclude: ['food'] } }, ['t08', 't07']],
    ['a merchant', { merchants: { include: ['us_starbucks'] } }, ['t06', 't05', 't03']],
    [
      'an excluded merchant',
      { merchants: { exclude: ['us_heb', 'us_employer'] } },
      ['t06', 't05', 't03'],
    ],
    ['an account', { accounts: ['us_checking'] }, ['t08', 't06']],
    ['kinds', { kinds: ['refund', 'income'] }, ['t08', 't07']],
    ['money in', { direction: 'in' }, ['t08', 't07']],
    [
      'money out',
      { direction: 'out', period: { type: 'range', from: '2026-12-01' } },
      ['t06', 't05', 't04'],
    ],
    ['an amount, inclusive and absolute', { amount: { min: 40, max: 90 } }, ['t07', 't04', 't02']],
    ['weekends', { weekdays: ['sat', 'sun'] }, ['t07', 't06', 't05', 't03']],
    ['Mondays', { weekdays: ['mon'] }, ['t01']],
    ['text, in any case and with accents', { text: 'stárbucks' }, ['t06', 't05', 't03']],
    ['transfers', { includeTransfers: true, accounts: ['us_checking'] }, ['t09', 't08', 't06']],
  ])('%s', (_, filters, ids) => {
    expect(list(filters)).toEqual(ids);
  });
});

it('takes an amount of zero for neither money out nor money in', () => {
  const count = (filters: Filters) => {
    const result = execute({ v: 1, filters, view: { kind: 'list' } }, us, [txn('2026-12-01', 0)]);
    return result.kind === 'list' ? result.count : null;
  };
  expect([count({}), count({ direction: 'out' }), count({ direction: 'in' })]).toEqual([1, 0, 0]);
});

describe('execute: list', () => {
  it('sorts by date, amount or merchant name, newest first within ties', () => {
    expect(list({ kinds: ['purchase'] }, { sort: { by: 'date', dir: 'asc' } })).toEqual([
      't01',
      't03',
      't02',
      't04',
      't05',
      't06',
    ]);
    expect(list({}, { sort: { by: 'amount', dir: 'desc' } })).toEqual([
      't08',
      't02',
      't07',
      't04',
      't01',
      't05',
      't06',
      't03',
    ]);
    expect(list({}, { sort: { by: 'amount', dir: 'asc' }, limit: 2 })).toEqual(['t03', 't06']);
    expect(list({ direction: 'out' }, { sort: { by: 'merchant', dir: 'asc' } })).toEqual([
      't04',
      't02',
      't01',
      't06',
      't05',
      't03',
    ]);
    expect(list({ direction: 'out' }, { sort: { by: 'merchant', dir: 'desc' } })).toEqual([
      't06',
      't05',
      't03',
      't04',
      't02',
      't01',
    ]);
  });

  it('totals every match, whatever the limit, and keeps the rows as they are', () => {
    expect(run({}, { kind: 'list', limit: 1 })).toEqual({
      kind: 'list',
      range: { from: '2025-06-16', to: '2026-12-15', truncated: false },
      page: 0,
      rows: [
        {
          id: 't08',
          accountId: 'us_checking',
          postedOn: '2026-12-11',
          merchantId: 'us_employer',
          descriptor: 'H-E-B #123 AUSTIN TX',
          amountMinor: 245000,
          categoryId: 'salary',
          kind: 'income',
          refTxnId: null,
        },
      ],
      count: 8,
      outMinor: 17800,
      inMinor: 249000,
    });
    expect(run({}, { kind: 'list' }, { page: 1 })).toMatchObject({ page: 1, rows: [], count: 8 });
  });
});

describe('executeStats', () => {
  const thisMonth = { type: 'relative', unit: 'month', offset: 0, toDate: true } as const;

  it('keeps money out and money in apart, for the period and the one before, aligned', () => {
    expect(executeStats({ period: thisMonth }, us, ROWS)).toMatchObject({
      range: { from: '2026-12-01', to: '2026-12-15' },
      current: { outMinor: 5300, inMinor: 249000, count: 5 }, // no transfer, nothing from today
      previous: {
        flow: { outMinor: 3500, inMinor: 0, count: 2 }, // not the 20th
        ranges: { comparison: { from: '2026-11-01', to: '2026-11-15' } },
      },
    });
  });

  it('applies the filters to both periods', () => {
    const { current, previous } = executeStats(
      { period: thisMonth, categories: { include: ['coffee'] } },
      us,
      ROWS,
    );
    expect(current).toEqual({ outMinor: 1300, inMinor: 0, count: 2 });
    expect(previous?.flow).toEqual({ outMinor: 500, inMinor: 0, count: 1 });
  });

  it('has no previous period without a relative one, and zeros without data', () => {
    expect(executeStats({}, us, ROWS)).toMatchObject({ current: { count: 8 }, previous: null });
    const future = { type: 'range', from: '2027-01-01' } as const;
    expect(executeStats({ period: future }, us, ROWS)).toEqual({
      range: null,
      current: { outMinor: 0, inMinor: 0, count: 0 },
      previous: null,
    });
  });
});

describe('execute: total', () => {
  it.each([
    ['sum', 17800],
    ['count', 6],
    ['avg', 2967], // 17800 / 6 = 2966.67
    ['max', 9000],
  ] as const)('%s', (metric, value) => {
    expect(run({ direction: 'out' }, { kind: 'total', metric })).toMatchObject({ value, count: 6 });
  });
});

describe('execute: breakdown', () => {
  const out: Filters = { direction: 'out' };

  it('groups by every dimension, largest first', () => {
    const by = (view: Partial<Extract<View, { kind: 'breakdown' }>>) => {
      const result = run(out, { kind: 'breakdown', metric: 'sum', by: 'category', ...view });
      return result.kind === 'breakdown' ? result.items.map((i) => [i.key, i.value, i.count]) : [];
    };
    expect(by({})).toEqual([
      ['groceries', 16000, 3],
      ['coffee', 1800, 3],
    ]);
    expect(by({ by: 'parent_category' })).toEqual([['food', 17800, 6]]);
    expect(by({ by: 'merchant' })).toEqual([
      ['us_heb', 16000, 3],
      ['us_starbucks', 1800, 3],
    ]);
    expect(by({ by: 'account' })).toEqual([
      ['us_credit', 17200, 5],
      ['us_checking', 600, 1],
    ]);
    expect(by({ sort: 'value_asc' })).toEqual([
      ['coffee', 1800, 3],
      ['groceries', 16000, 3],
    ]);
    // Both have three: the key decides, whichever way the values run.
    expect(by({ metric: 'count' })).toEqual([
      ['coffee', 3, 3],
      ['groceries', 3, 3],
    ]);
    expect(by({ metric: 'count', sort: 'value_asc' })).toEqual([
      ['coffee', 3, 3],
      ['groceries', 3, 3],
    ]);
  });

  it('keeps the dataset’s week order for weekdays, or ranks them when limited', () => {
    const days = (ctx: typeof us, limit?: number) => {
      const result = run(
        out,
        { kind: 'breakdown', metric: 'sum', by: 'weekday', ...(limit ? { limit } : {}) },
        {},
        ctx,
      );
      return result.kind === 'breakdown' ? result.items.map((i) => i.key) : [];
    };
    expect(days(us)).toEqual(['sun', 'mon', 'tue', 'fri', 'sat']);
    expect(days({ ...us, weekStart: 'mon' })).toEqual(['mon', 'tue', 'fri', 'sat', 'sun']);
    expect(days(us, 2)).toEqual(['fri', 'tue']);
  });

  it('sorts by the name in the reader’s language', () => {
    const rows = ['us_credit', 'us_savings', 'us_checking'].map((accountId) =>
      txn('2026-12-01', -100, { accountId }),
    );
    const keys = (locale: 'en' | 'es') => {
      const view: View = { kind: 'breakdown', metric: 'sum', by: 'account', sort: 'label' };
      const ctx = queryContext('us', '2026-12-16', locale);
      const result = execute({ v: 1, filters: {}, view }, ctx, rows);
      return result.kind === 'breakdown' ? result.items.map((item) => item.key) : [];
    };
    // Checking, Credit card, Savings; Ahorros, Cuenta corriente, Tarjeta de crédito.
    expect(keys('en')).toEqual(['us_checking', 'us_credit', 'us_savings']);
    expect(keys('es')).toEqual(['us_savings', 'us_checking', 'us_credit']);
  });

  it('sorts merchants and categories by name, not by id', () => {
    const keys = (by: 'merchant' | 'category', rows: Change[]) => {
      const view: View = { kind: 'breakdown', metric: 'sum', by, sort: 'label' };
      const result = execute(
        { v: 1, filters: {}, view },
        us,
        rows.map((row, i) => txn('2026-12-01', -100 * (i + 1), row)),
      );
      return result.kind === 'breakdown' ? result.items.map((item) => item.key) : [];
    };
    const merchants = ['us_aldi', 'us_ranch_99', 'us_salt_lick', 'us_shake_shack'];
    // 99 Ranch Market, Aldi, Shake Shack, The Salt Lick.
    expect(
      keys(
        'merchant',
        merchants.map((merchantId) => ({ merchantId })),
      ),
    ).toEqual(['us_ranch_99', 'us_aldi', 'us_shake_shack', 'us_salt_lick']);
    const categories = ['delivery', 'doctor', 'coffee'];
    // Coffee, Doctors, Food delivery.
    expect(
      keys(
        'category',
        categories.map((categoryId) => ({ categoryId })),
      ),
    ).toEqual(['coffee', 'doctor', 'delivery']);
  });

  it('puts weekdays with the same value in the order of the week', () => {
    const rows = ['2026-12-06', '2026-12-04', '2026-12-02', '2026-12-05'].map((day) =>
      txn(day, -100),
    );
    const view: View = { kind: 'breakdown', metric: 'sum', by: 'weekday', limit: 7 };
    expect(execute({ v: 1, filters: {}, view }, us, rows)).toMatchObject({
      items: [{ key: 'wed' }, { key: 'fri' }, { key: 'sat' }, { key: 'sun' }],
    });
  });

  it('merges the groups past the limit into one, measured over their transactions', () => {
    expect(run({}, { kind: 'breakdown', metric: 'avg', by: 'category', limit: 2 })).toMatchObject({
      items: [
        { key: 'salary', value: 245000, count: 1 },
        { key: 'groceries', value: 5333, count: 3 },
      ],
      other: { groups: 2, value: 1450, count: 4 }, // (4000 + 1800) / 4
      total: { value: 33350, count: 8 },
    });
    expect(run({}, { kind: 'breakdown', metric: 'avg', by: 'category', limit: 4 })).toMatchObject({
      other: null,
    });
  });
});

describe('execute: trend', () => {
  const period = { type: 'range' as const, from: '2026-11-20', to: '2026-12-31' };
  const trend = (bucket: 'day' | 'week' | 'month', metric: 'sum' | 'avg', ctx = us) => {
    const result = run({ period, direction: 'out' }, { kind: 'trend', metric, bucket }, {}, ctx);
    return result.kind === 'trend' ? result.buckets.map((b) => [b.start, b.value, b.count]) : [];
  };

  it('fills every bucket up to yesterday', () => {
    expect(trend('month', 'sum')).toEqual([
      ['2026-11-01', 9000, 1],
      ['2026-12-01', 5300, 3],
    ]);
    expect(trend('week', 'sum')).toEqual([
      ['2026-11-15', 9000, 1],
      ['2026-11-22', 0, 0],
      ['2026-11-29', 4700, 2],
      ['2026-12-06', 600, 1],
      ['2026-12-13', 0, 0],
    ]);
    expect(trend('day', 'sum')).toHaveLength(26);
  });

  it('starts weeks on Monday where the dataset does, and has no average for an empty one', () => {
    expect(trend('week', 'avg', { ...us, weekStart: 'mon' })).toEqual([
      ['2026-11-16', 9000, 1],
      ['2026-11-23', null, 0],
      ['2026-11-30', 1767, 3],
      ['2026-12-07', null, 0],
      ['2026-12-14', null, 0],
    ]);
  });
});

describe('execute: compare', () => {
  const thisMonth = { type: 'relative' as const, unit: 'month' as const, offset: 0, toDate: true };
  const lastMonth = { type: 'relative' as const, unit: 'month' as const, offset: -1 };
  const filters: Filters = { direction: 'out', period: thisMonth };

  it('compares aligned stretches', () => {
    expect(run(filters, { kind: 'compare', metric: 'sum', with: lastMonth })).toEqual({
      kind: 'compare',
      ranges: {
        main: { from: '2026-12-01', to: '2026-12-15', truncated: false },
        comparison: { from: '2026-11-01', to: '2026-11-15', truncated: false },
        inProgress: true,
        shortened: 'comparison',
      },
      total: { current: { value: 5300, count: 3 }, previous: { value: 3500, count: 2 } },
      items: null,
      other: null,
    });
  });

  it('puts the biggest changes first, in either direction', () => {
    const whole = { type: 'range' as const, from: '2026-11-01', to: '2026-11-30' };
    const result = run(filters, { kind: 'compare', metric: 'sum', with: whole, by: 'category' });
    // The range isn't a "to date" period's match, but it still aligns to 15 days.
    expect(result).toMatchObject({
      items: [
        { key: 'groceries', current: { value: 4000 }, previous: { value: 3000 } },
        { key: 'coffee', current: { value: 1300 }, previous: { value: 500 } },
      ],
    });
  });

  it('has no group for what is in neither period, and ranks by the change, not the size', () => {
    const rows = [
      txn('2026-12-01', -10000), // groceries: large, and almost the same
      txn('2026-11-01', -9900),
      txn('2026-12-02', -700, coffee),
      txn('2026-09-01', -50000, { merchantId: 'us_cvs', categoryId: 'pharmacy' }),
    ];
    const view: View = { kind: 'compare', metric: 'sum', with: lastMonth, by: 'category' };
    const result = execute({ v: 1, filters, view }, us, rows);
    expect(result.kind === 'compare' && result.items?.map((item) => item.key)).toEqual([
      'coffee',
      'groceries',
    ]);
  });

  it('keeps groups that exist on one side only, and merges the rest', () => {
    const everything: Filters = { period: thisMonth };
    expect(
      run(everything, {
        kind: 'compare',
        metric: 'max',
        with: lastMonth,
        by: 'category',
        limit: 1,
      }),
    ).toMatchObject({
      items: [
        {
          key: 'salary',
          current: { value: 245000, count: 1 },
          previous: { value: null, count: 0 },
        },
      ],
      other: { groups: 3, current: { value: 4000, count: 4 }, previous: { value: 3000, count: 2 } },
    });
  });
});
