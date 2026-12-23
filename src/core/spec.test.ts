import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { foldCase } from './search-text';
import { QuerySpecSchema, type QuerySpec } from './spec';

const base: QuerySpec = { v: 1, filters: {}, view: { kind: 'list' } };
const accepts = (spec: unknown) => QuerySpecSchema.safeParse(spec).success;
const withFilters = (filters: Record<string, unknown>) => ({ ...base, filters });
const withView = (view: Record<string, unknown>) => ({ ...base, view });
const withPeriod = (period: Record<string, unknown>) => withFilters({ period });

describe('QuerySpecSchema (plan 7.3)', () => {
  it('accepts the smallest spec and a full one', () => {
    expect(accepts(base)).toBe(true);
    expect(
      accepts({
        v: 1,
        filters: {
          period: { type: 'relative', unit: 'month', offset: -2, span: 3, toDate: true },
          categories: { include: ['food'], exclude: ['bars'] },
          merchants: { include: ['us_heb'] },
          accounts: ['us_credit'],
          kinds: ['purchase', 'refund'],
          direction: 'out',
          amount: { min: 0, max: 100.5 },
          weekdays: ['sat', 'sun'],
          text: 'uber',
          includeTransfers: false,
        },
        view: {
          kind: 'compare',
          metric: 'sum',
          with: { type: 'last_n_days', n: 30 },
          by: 'category',
          limit: 5,
        },
      }),
    ).toBe(true);
  });

  it('rejects another version, missing parts and unknown keys anywhere', () => {
    expect(accepts({ ...base, v: 2 })).toBe(false);
    expect(accepts({ v: 1, view: { kind: 'list' } })).toBe(false);
    expect(accepts({ v: 1, filters: {} })).toBe(false);
    expect(accepts({ ...base, extra: true })).toBe(false);
    expect(accepts(withFilters({ sql: 'DROP TABLE' }))).toBe(false);
    expect(accepts(withView({ kind: 'list', raw: 1 }))).toBe(false);
    expect(accepts(withPeriod({ type: 'last_n_days', n: 3, unit: 'day' }))).toBe(false);
  });

  it.each([
    [
      'offset',
      { type: 'relative', unit: 'month', offset: -24 },
      { type: 'relative', unit: 'month', offset: -25 },
    ],
    [
      'offset above 0',
      { type: 'relative', unit: 'month', offset: 0 },
      { type: 'relative', unit: 'month', offset: 1 },
    ],
    [
      'span',
      { type: 'relative', unit: 'week', offset: 0, span: 24 },
      { type: 'relative', unit: 'week', offset: 0, span: 25 },
    ],
    [
      'span below 1',
      { type: 'relative', unit: 'week', offset: 0, span: 1 },
      { type: 'relative', unit: 'week', offset: 0, span: 0 },
    ],
    ['n', { type: 'last_n_days', n: 548 }, { type: 'last_n_days', n: 549 }],
    ['n below 1', { type: 'last_n_days', n: 1 }, { type: 'last_n_days', n: 0 }],
    ['whole numbers', { type: 'last_n_days', n: 7 }, { type: 'last_n_days', n: 7.5 }],
    [
      'units',
      { type: 'relative', unit: 'quarter', offset: 0 },
      { type: 'relative', unit: 'decade', offset: 0 },
    ],
    [
      'the first year',
      { type: 'range', from: '1900-01-01' },
      { type: 'range', from: '0050-01-01' },
    ],
    ['the last year', { type: 'range', from: '2199-12-31' }, { type: 'range', from: '2200-01-01' }],
    [
      'calendar dates',
      { type: 'range', from: '2028-02-29' },
      { type: 'range', from: '2027-02-29' },
    ],
    [
      'date format',
      { type: 'range', from: '2026-08-01', to: '2026-08-31' },
      { type: 'range', from: '2026-8-1' },
    ],
  ])('limits the period %s', (_, valid, invalid) => {
    expect(accepts(withPeriod(valid))).toBe(true);
    expect(accepts(withPeriod(invalid))).toBe(false);
  });

  it.each([
    ['list limit', { kind: 'list', limit: 100 }, { kind: 'list', limit: 101 }],
    ['list limit below 1', { kind: 'list', limit: 1 }, { kind: 'list', limit: 0 }],
    [
      'breakdown limit',
      { kind: 'breakdown', metric: 'sum', by: 'merchant', limit: 20 },
      { kind: 'breakdown', metric: 'sum', by: 'merchant', limit: 21 },
    ],
    [
      'compare limit',
      { kind: 'compare', metric: 'sum', with: { type: 'last_n_days', n: 7 }, limit: 1 },
      { kind: 'compare', metric: 'sum', with: { type: 'last_n_days', n: 7 }, limit: 0 },
    ],
    ['metric', { kind: 'total', metric: 'max' }, { kind: 'total', metric: 'median' }],
    [
      'breakdown by',
      { kind: 'breakdown', metric: 'sum', by: 'weekday' },
      { kind: 'breakdown', metric: 'sum', by: 'day' },
    ],
    [
      'trend bucket',
      { kind: 'trend', metric: 'count', bucket: 'month' },
      { kind: 'trend', metric: 'count', bucket: 'year' },
    ],
    [
      'list sort',
      { kind: 'list', sort: { by: 'merchant', dir: 'asc' } },
      { kind: 'list', sort: { by: 'category', dir: 'asc' } },
    ],
    ['view kind', { kind: 'total', metric: 'sum' }, { kind: 'chart', metric: 'sum' }],
  ])('limits the view: %s', (_, valid, invalid) => {
    expect(accepts(withView(valid))).toBe(true);
    expect(accepts(withView(invalid))).toBe(false);
  });

  it.each([
    ['text length', { text: 'x'.repeat(40) }, { text: 'x'.repeat(41) }],
    ['empty text', { text: 'x' }, { text: '' }],
    ['blank text', { text: 'a b' }, { text: '  ' }],
    ['leading space', { text: 'uber eats' }, { text: ' uber' }],
    ['trailing space', { text: 'x' }, { text: 'uber\n' }],
    ['control characters', { text: 'uber eats' }, { text: 'a\u0000b' }],
    ['accents alone', { text: 'é' }, { text: '\u0301' }],
    ['format characters', { text: 'uber' }, { text: 'u\u200bber' }],
    ['accents, however typed', { text: 'e\u0301xito' }, { text: '\u00e9\u0332xito' }],
    ['letters above letters', { text: 'star' }, { text: 'star\u0363\u0364\u0365' }],
    ['variation selectors', { text: 'star' }, { text: 'star\u{e0148}\u{e0149}' }],
    ['inner newlines', { text: 'uber eats' }, { text: 'uber\neats' }],
    ['repeated kinds', { kinds: ['fee', 'refund'] }, { kinds: ['fee', 'fee'] }],
    ['repeated weekdays', { weekdays: ['sat', 'sun'] }, { weekdays: ['sat', 'sat'] }],
    [
      'repeated ids',
      { merchants: { include: ['us_heb', 'us_cvs'] } },
      { merchants: { include: ['us_heb', 'us_heb'] } },
    ],
    ['empty kinds', { kinds: ['fee'] }, { kinds: [] }],
    ['empty accounts', { accounts: ['us_credit'] }, { accounts: [] }],
    ['empty includes', { categories: { include: ['food'] } }, { categories: { include: [] } }],
    ['empty weekdays', { weekdays: ['mon'] }, { weekdays: [] }],
    ['negative amounts', { amount: { min: 0 } }, { amount: { min: -1 } }],
    ['amount numbers', { amount: { max: 10 } }, { amount: { max: '10' } }],
    ['kinds', { kinds: ['interest'] }, { kinds: ['loan'] }],
    ['weekdays', { weekdays: ['mon'] }, { weekdays: ['monday'] }],
    ['direction', { direction: 'in' }, { direction: 'both' }],
    ['ids', { accounts: ['us_credit'] }, { accounts: ["us_credit' OR 1=1"] }],
    ['id length', { accounts: ['a'.repeat(64)] }, { accounts: ['a'.repeat(65)] }],
    [
      'id lists',
      { categories: { include: Array.from({ length: 50 }, (_, i) => `c${String(i)}`) } },
      { categories: { include: Array.from({ length: 51 }, (_, i) => `c${String(i)}`) } },
    ],
  ])('limits the filters: %s', (_, valid, invalid) => {
    expect(accepts(withFilters(valid))).toBe(true);
    expect(accepts(withFilters(invalid))).toBe(false);
  });
});

describe('a text that a descriptor can contain', () => {
  // What Explain's prompt holds of a visitor's words (docs/threat-model.md). Descriptors are printable ASCII.
  const plain = fc.constantFrom(...Array.from('starbucks #12'));
  const extra = fc.oneof(
    fc.integer({ min: 0x300, max: 0x36f }), // accents, and small letters to go above another
    fc.integer({ min: 0xc0, max: 0x24f }), // letters with their accent
    fc.constantFrom(0x212a, 0xfe0f, 0x20dd, 0xe0100, 0xe01ef, 0x200d, 0x115f),
    fc.integer({ min: 0x20, max: 0xffff }),
  );
  const text = fc
    .array(
      fc.oneof(
        { weight: 4, arbitrary: plain },
        extra.map((c) => String.fromCodePoint(c)),
      ),
      {
        minLength: 1,
        maxLength: 20,
      },
    )
    .map((characters) => characters.join(''));

  it('has a letter of its own for each letter of the descriptor, and nothing else', async () => {
    let matching = 0;
    await fc.assert(
      fc.property(text, (each) => {
        const folded = foldCase(each);
        if (!/^[ -~]+$/.test(folded) || !accepts(withFilters({ text: each }))) return;
        matching += 1;
        expect(Array.from(each.normalize('NFC'))).toHaveLength(folded.length);
      }),
      { numRuns: 2000 },
    );
    expect(matching).toBeGreaterThan(100);
  });
});
