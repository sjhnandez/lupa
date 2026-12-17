import { describe, expect, it } from 'vitest';

import { number, oneOf, text, textOrNull } from './rows';

describe('text', () => {
  it('passes text through', () => {
    expect(text('2026-12-17', 'posted_on')).toBe('2026-12-17');
    expect(text('', 'descriptor')).toBe('');
  });

  it.each([
    [null, 'null'],
    [undefined, 'undefined'],
    [42, 'number'],
    [new Date(0), 'object'],
  ])('refuses %s, naming the column', (value, got) => {
    expect(() => text(value, 'posted_on')).toThrow(`Column posted_on: expected text, got ${got}.`);
  });
});

describe('textOrNull', () => {
  it('keeps null and text', () => {
    expect(textOrNull(null, 'ref_txn_id')).toBeNull();
    expect(textOrNull('t-1', 'ref_txn_id')).toBe('t-1');
  });

  it('refuses anything else, undefined included', () => {
    expect(() => textOrNull(undefined, 'ref_txn_id')).toThrow('got undefined');
    expect(() => textOrNull(7, 'ref_txn_id')).toThrow('got number');
  });
});

describe('number', () => {
  it('passes numbers through', () => {
    expect(number(0.25, 'score')).toBe(0.25);
  });

  it('refuses a number sent as text, which bigint and numeric are', () => {
    expect(() => number('0.25', 'score')).toThrow('Column score: expected a number, got string.');
  });
});

describe('oneOf', () => {
  const KINDS = ['purchase', 'refund'] as const;

  it('returns the value when it is in the list', () => {
    expect(oneOf(KINDS, 'refund', 'kind')).toBe('refund');
  });

  it('refuses one that is not, listing what it expected', () => {
    expect(() => oneOf(KINDS, 'gift', 'kind')).toThrow(
      'Column kind: expected purchase | refund, got string.',
    );
    expect(() => oneOf(KINDS, null, 'kind')).toThrow('got null');
  });
});
