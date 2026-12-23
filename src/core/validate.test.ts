import { describe, expect, it } from 'vitest';

import { specCatalog } from '@/data/catalog';

import { canonicalJson, MAX_SPEC_BYTES } from './encode';
import type { QuerySpec } from './spec';
import { validateSpec } from './validate';

const catalog = specCatalog('us');
const spec = (
  filters: QuerySpec['filters'],
  view: QuerySpec['view'] = { kind: 'list' },
): QuerySpec => ({
  v: 1,
  filters,
  view,
});

describe('validateSpec (plan 7.3)', () => {
  it('accepts a valid spec and returns it parsed', () => {
    const input = spec({
      categories: { include: ['food'], exclude: ['bars'] },
      merchants: { include: ['us_heb', 'us_lt_lamar_coffee'] },
      accounts: ['us_credit'],
      amount: { min: 10, max: 10 },
      period: { type: 'range', from: '2026-08-01', to: '2026-08-01' },
    });
    expect(validateSpec(input, catalog)).toEqual({ ok: true, spec: input });
  });

  it('reports schema problems with their path', () => {
    const result = validateSpec(
      { v: 1, filters: { text: 'x'.repeat(41) }, view: { kind: 'list', limit: 500 } },
      catalog,
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors.map((e) => [e.code, e.path])).toEqual([
      ['invalid_spec', 'filters.text'],
      ['invalid_spec', 'view.limit'],
    ]);
    expect(validateSpec('not a spec', catalog)).toMatchObject({
      ok: false,
      errors: [{ code: 'invalid_spec', path: '' }],
    });
  });

  it.each<[string, unknown, string]>([
    ['filters.period.from', { period: { type: 'range', from: '1899-12-31' } }, 'Date out of range'],
    ['filters.kinds', { kinds: ['fee', 'fee'] }, 'Repeated values'],
    ['filters.text', { text: '\u0301' }, 'Nothing to look for'],
  ])('says what is wrong with %s', (path, filters, message) => {
    expect(validateSpec({ v: 1, filters, view: { kind: 'list' } }, catalog)).toEqual({
      ok: false,
      errors: [{ code: 'invalid_spec', path, message }],
    });
  });

  it.each([
    [
      'category to include',
      spec({ categories: { include: ['food', 'pets'] } }),
      'unknown_category',
      'filters.categories.include.1',
      'Unknown category "pets".',
    ],
    [
      'category to exclude',
      spec({ categories: { exclude: ['pets'] } }),
      'unknown_category',
      'filters.categories.exclude.0',
      'Unknown category "pets".',
    ],
    [
      'merchant to include',
      spec({ merchants: { include: ['co_exito'] } }),
      'unknown_merchant',
      'filters.merchants.include.0',
      'Unknown merchant "co_exito".',
    ],
    [
      'merchant to exclude',
      spec({ merchants: { exclude: ['us_heb', 'us_nope'] } }),
      'unknown_merchant',
      'filters.merchants.exclude.1',
      'Unknown merchant "us_nope".',
    ],
    [
      'account',
      spec({ accounts: ['co_credit'] }),
      'unknown_account',
      'filters.accounts.0',
      'Unknown account "co_credit".',
    ],
  ])(
    'rejects an unknown %s, ids from the other dataset included',
    (_, input, code, path, message) => {
      expect(validateSpec(input, catalog)).toEqual({
        ok: false,
        errors: [{ code, path, message }],
      });
    },
  );

  it('rejects a minimum above the maximum', () => {
    expect(validateSpec(spec({ amount: { min: 100, max: 99.99 } }), catalog)).toEqual({
      ok: false,
      errors: [
        {
          code: 'amount_range',
          path: 'filters.amount',
          message: 'The minimum amount (100) is above the maximum (99.99).',
        },
      ],
    });
    expect(validateSpec(spec({ amount: { min: 100 } }), catalog).ok).toBe(true);
    expect(validateSpec(spec({ amount: { max: 1 } }), catalog).ok).toBe(true);
  });

  it('rejects a range that ends before it starts, in the filters and in a comparison', () => {
    const backwards = { type: 'range' as const, from: '2026-08-02', to: '2026-08-01' };
    expect(validateSpec(spec({ period: backwards }), catalog)).toEqual({
      ok: false,
      errors: [
        {
          code: 'date_order',
          path: 'filters.period',
          message: 'The range starts (2026-08-02) after it ends (2026-08-01).',
        },
      ],
    });
    const compare = spec({}, { kind: 'compare', metric: 'sum', with: backwards });
    expect(validateSpec(compare, catalog)).toMatchObject({
      ok: false,
      errors: [{ code: 'date_order', path: 'view.with' }],
    });
    expect(validateSpec(spec({ period: { type: 'range', from: '2026-08-02' } }), catalog).ok).toBe(
      true,
    );
  });

  it('rejects a relative period that runs past the current unit', () => {
    const ahead = { type: 'relative' as const, unit: 'month' as const, offset: 0, span: 3 };
    expect(validateSpec(spec({ period: ahead }), catalog)).toEqual({
      ok: false,
      errors: [
        {
          code: 'period_span',
          path: 'filters.period',
          message: 'A span of 3 from offset 0 runs past the current month.',
        },
      ],
    });
    const compare = spec({}, { kind: 'compare', metric: 'sum', with: { ...ahead, offset: -1 } });
    expect(validateSpec(compare, catalog)).toMatchObject({
      ok: false,
      errors: [{ code: 'period_span', path: 'view.with' }],
    });
    expect(validateSpec(spec({ period: { ...ahead, offset: -2 } }), catalog).ok).toBe(true);
    expect(
      validateSpec(spec({ period: { type: 'relative', unit: 'week', offset: 0 } }), catalog).ok,
    ).toBe(true);
  });

  it('rejects a spec too large to travel in a URL', () => {
    const many = (prefix: string) =>
      Array.from({ length: 50 }, (_, i) => `${prefix}${'x'.repeat(50)}${String(i)}`);
    const big = spec({ merchants: { include: many('a'), exclude: many('b') } });
    const known = { ...catalog, merchants: new Set([...many('a'), ...many('b')]) };
    const result = validateSpec(big, known);
    expect(result).toMatchObject({ ok: false, errors: [{ code: 'too_large', path: '' }] });
    expect(result.ok ? '' : result.errors[0]?.message).toMatch(
      /^The spec takes \d+ bytes; the limit is 4096\.$/,
    );
    // Right at the limit it still travels: take what is over from the ids, one letter each.
    const over = new TextEncoder().encode(canonicalJson(big)).length - MAX_SPEC_BYTES;
    const cut = ([first = '', ...rest]: string[]) => [...rest, first.replace('x', '')];
    let ids = many('b');
    for (let i = 0; i < over; i += 1) ids = cut(ids);
    const full = spec({ merchants: { include: many('a'), exclude: ids } });
    expect(new TextEncoder().encode(canonicalJson(full)).length).toBe(MAX_SPEC_BYTES);
    expect(
      validateSpec(full, { ...known, merchants: new Set([...many('a'), ...ids]) }),
    ).toMatchObject({ ok: true });
    const small = spec({ merchants: { include: many('a').slice(0, 10) } });
    expect(validateSpec(small, known).ok).toBe(true);
  });

  it('reports every problem at once', () => {
    const result = validateSpec(
      spec(
        {
          accounts: ['x'],
          categories: { include: ['y'] },
          amount: { min: 2, max: 1 },
          period: { type: 'range', from: '2026-01-02', to: '2026-01-01' },
        },
        {
          kind: 'compare',
          metric: 'sum',
          with: { type: 'range', from: '2026-01-02', to: '2026-01-01' },
        },
      ),
      catalog,
    );
    expect(result.ok ? [] : result.errors.map((e) => e.code)).toEqual([
      'unknown_category',
      'unknown_account',
      'amount_range',
      'date_order',
      'date_order',
    ]);
  });
});
