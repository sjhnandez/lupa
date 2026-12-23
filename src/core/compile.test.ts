import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { CATALOGS, CATEGORIES, queryContext } from '@/data/catalog';

import { querySpecArb } from '../../test/helpers/spec-arbitrary';

import { compile, compileStats } from './compile';
import type { Filters, QuerySpec, View } from './spec';

const us = queryContext('us', '2026-12-16', 'en');
const co = queryContext('co', '2026-12-16', 'es');
const spec = (filters: Filters, view: View): QuerySpec => ({ v: 1, filters, view });
/** The statement and its parameters, as "How this was answered" shows them. */
const shown = (s: QuerySpec, ctx = us, page = 0) => {
  const { sql, params } = compile(s, ctx, { page });
  return `${sql}\n-- ${JSON.stringify(params)}`;
};
const lastMonth = { type: 'relative' as const, unit: 'month' as const, offset: -1 };

describe('compile: one SQL snapshot per view', () => {
  it('list, with every filter', () => {
    const filters: Filters = {
      period: lastMonth,
      categories: { include: ['entertainment'], exclude: ['games'] },
      merchants: { include: ['us_netflix'], exclude: ['us_hulu'] },
      accounts: ['us_credit'],
      kinds: ['purchase'],
      direction: 'out',
      amount: { min: 5, max: 20.5 },
      weekdays: ['sat', 'sun'],
      text: '100%_\\ Café',
    };
    expect(shown(spec(filters, { kind: 'list', limit: 60 }), us, 1)).toMatchSnapshot();
  });

  it('list, by amount and by merchant', () => {
    expect(
      shown(spec({}, { kind: 'list', sort: { by: 'amount', dir: 'desc' }, limit: 10 })),
    ).toMatchSnapshot();
    expect(
      shown(spec({}, { kind: 'list', sort: { by: 'merchant', dir: 'asc' } })),
    ).toMatchSnapshot();
  });

  it('total', () => {
    expect(
      shown(spec({ direction: 'in', includeTransfers: true }, { kind: 'total', metric: 'avg' })),
    ).toMatchSnapshot();
  });

  it('breakdown, by every dimension and order', () => {
    expect(
      shown(spec({}, { kind: 'breakdown', metric: 'sum', by: 'parent_category' })),
    ).toMatchSnapshot();
    expect(
      shown(
        spec({}, { kind: 'breakdown', metric: 'avg', by: 'merchant', sort: 'value_asc', limit: 3 }),
      ),
    ).toMatchSnapshot();
    expect(
      shown(spec({}, { kind: 'breakdown', metric: 'max', by: 'merchant', sort: 'label' })),
    ).toMatchSnapshot();
    expect(
      shown(spec({}, { kind: 'breakdown', metric: 'count', by: 'account', sort: 'label' }), co),
    ).toMatchSnapshot();
    expect(shown(spec({}, { kind: 'breakdown', metric: 'sum', by: 'weekday' }))).toMatchSnapshot();
  });

  it('trend, with each dataset’s weeks', () => {
    expect(
      shown(spec({ period: lastMonth }, { kind: 'trend', metric: 'sum', bucket: 'week' })),
    ).toMatchSnapshot();
    expect(
      shown(spec({ period: lastMonth }, { kind: 'trend', metric: 'sum', bucket: 'week' }), co),
    ).toMatchSnapshot();
    expect(shown(spec({}, { kind: 'trend', metric: 'count', bucket: 'month' }))).toMatchSnapshot();
  });

  it('compare, with and without groups', () => {
    const twoMonthsAgo = { ...lastMonth, offset: -2 };
    expect(
      shown(spec({ period: lastMonth }, { kind: 'compare', metric: 'sum', with: twoMonthsAgo })),
    ).toMatchSnapshot();
    expect(
      shown(
        spec(
          { period: lastMonth },
          { kind: 'compare', metric: 'avg', with: twoMonthsAgo, by: 'merchant', limit: 5 },
        ),
      ),
    ).toMatchSnapshot();
  });

  it('the stat tiles, with and without a period before', () => {
    const filters: Filters = { period: lastMonth, direction: 'out' };
    const { sql, params } = compileStats(filters, us);
    expect(`${sql}\n-- ${JSON.stringify(params)}`).toMatchSnapshot();
    expect(compileStats({}, us).sql).toContain('false as is_previous');
  });

  it('matches nothing when the period has no days with data', () => {
    const { sql } = compile(
      spec({ period: { type: 'range', from: '2026-12-16' } }, { kind: 'total', metric: 'sum' }),
      us,
    );
    expect(sql).toContain('and false');
  });
});

describe('compile: what reaches the SQL', () => {
  it('keeps every value from the spec out of the text, in the parameters', async () => {
    const arb = querySpecArb({
      categories: CATEGORIES.map((c) => c.id),
      merchants: CATALOGS.us.merchants.map((m) => m.id),
      accounts: CATALOGS.us.accounts.map((a) => a.id),
      texts: ["'; drop table transactions; --", '$1', '" or 1=1', "\\'"],
    });
    // The whole vocabulary of the statements: no quoted literal can come from anywhere else.
    const literals = new Set(["'transfer'", "'week'", "'month'"]);
    await fc.assert(
      fc.property(arb, (s) => {
        const { sql, params } = compile(s, us);
        for (const literal of sql.match(/'[^']*'/g) ?? []) expect(literals).toContain(literal);
        expect(sql).not.toMatch(/;|--|\/\*/);
        expect(sql).not.toMatch(/\bus_[a-z]|\d{4}-\d{2}/);
        expect(sql).not.toMatch(/set_config|current_setting|reset|\bset\b|\brole\b/i);
        expect(sql).toMatch(/^(select|with) /);
        // Each parameter is used, in order.
        expect(sql.match(/\$\d+/g)).toEqual(params.map((_, i) => `$${String(i + 1)}`));
      }),
      { numRuns: 500 },
    );
  });

  it('escapes LIKE’s wildcards and folds case and accents', () => {
    const { params } = compile(spec({ text: '50%_OFF\\Café' }, { kind: 'list' }), us);
    expect(params).toContain('%50\\%\\_off\\\\cafe%');
  });

  it('orders groups with the same name by id, as the engine does', () => {
    const ids = us.accounts.map(({ id }) => id).sort();
    expect(ids.length).toBeGreaterThan(1);
    const byLabel = spec({}, { kind: 'breakdown', metric: 'sum', by: 'account', sort: 'label' });
    const named = us.accounts.map((account) => ({ ...account, nameEn: 'Card' }));
    for (const accounts of [named, named.toReversed()]) {
      const { params } = compile(byLabel, { ...us, accounts });
      expect(params.flat().filter((p) => ids.some((id) => id === p))).toEqual(ids);
    }
  });

  it('expands parent categories to the children transactions carry', () => {
    const { params } = compile(
      spec({ categories: { include: ['transport', 'coffee'] } }, { kind: 'list' }),
      us,
    );
    expect(params).toContainEqual([
      'coffee',
      'ride_hailing',
      'fuel',
      'public_transit',
      'parking_tolls',
    ]);
  });
});

describe('compile: reading rows', () => {
  it('refuses a bucket outside the range, which would mean the SQL and the week disagree', () => {
    const { decode } = compile(
      spec({ period: lastMonth }, { kind: 'trend', metric: 'sum', bucket: 'month' }),
      us,
    );
    expect(() => decode([{ start: '2026-10-01', count: '1', sum: '5', max: '5' }])).toThrow(
      /outside the range/,
    );
    expect(decode([{ start: '2026-11-01', count: '2', sum: '7', max: '5' }])).toMatchObject({
      buckets: [{ start: '2026-11-01', value: 7, count: 2 }],
    });
    const strays = ['2026-09-01', '2026-10-01'].map((start) => ({ start, count: '1', sum: '5' }));
    expect(() => decode(strays)).toThrow('Buckets outside the range: 2026-09-01, 2026-10-01');
    expect(() => decode([{ start: null, count: '1', sum: '5', max: '5' }])).toThrow(/\bstart\b/);
  });

  it('names the column that is not what it should be', () => {
    const list = compile(spec({}, { kind: 'list' }), us);
    const row = {
      id: 'txn_us_20261201_01',
      account_id: 'us_credit',
      posted_on: '2026-12-01',
      merchant_id: 'us_heb',
      descriptor: 'H-E-B',
      amount_minor: '-100',
      category_id: 'groceries',
      kind: 'purchase',
      ref_txn_id: null,
      count: '1',
      money_out: '-100',
      money_in: '0',
    };
    expect(list.decode([row])).toMatchObject({ rows: [{ id: row.id, amountMinor: -100 }] });
    const texts = ['id', 'account_id', 'posted_on', 'merchant_id', 'descriptor', 'category_id'];
    for (const column of [...texts, 'kind', 'ref_txn_id']) {
      expect(() => list.decode([{ ...row, [column]: 7 }])).toThrow(new RegExp(`\\b${column}\\b`));
    }
    const groups = compile(spec({}, { kind: 'breakdown', metric: 'sum', by: 'merchant' }), us);
    expect(() => groups.decode([{ key: 7, count: '1', sum: '5', max: '5' }])).toThrow(/\bkey\b/);
  });
});
