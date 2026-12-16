import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { QuerySpecSchema } from '@/core/spec';

import { querySpecArb } from './spec-arbitrary';

const pools = { categories: ['food', 'rent'], merchants: ['us_heb'], accounts: ['us_credit'] };
const FILTERS = [
  'period',
  'categories',
  'merchants',
  'accounts',
  'kinds',
  'direction',
  'amount',
  'weekdays',
  'text',
  'includeTransfers',
] as const;

describe('querySpecArb', () => {
  // Too many filters and most specs match nothing, so a property over them proves little.
  it.each([15, 40])('sets each filter %i times in 100', (filterPercent) => {
    const runs = 4000;
    const specs = fc.sample(querySpecArb({ ...pools, filterPercent }), { numRuns: runs, seed: 1 });
    for (const filter of FILTERS) {
      const share = (100 * specs.filter((s) => filter in s.filters).length) / runs;
      expect(Math.abs(share - filterPercent), `${filter}: ${share.toFixed(1)}%`).toBeLessThan(3);
    }
  });

  it('sets all of them or none at the ends, and stays valid', () => {
    const keys = (filterPercent: number) =>
      fc.sample(querySpecArb({ ...pools, filterPercent }), { numRuns: 50, seed: 1 }).map((spec) => {
        expect(QuerySpecSchema.safeParse(spec).error).toBeUndefined();
        return Object.keys(spec.filters).length;
      });
    expect(new Set(keys(0))).toEqual(new Set([0]));
    expect(new Set(keys(100))).toEqual(new Set([FILTERS.length]));
  });

  it('shrinks a failing case to fewer filters', () => {
    const result = fc.check(
      fc.property(querySpecArb({ ...pools, filterPercent: 50 }), (s) => !('text' in s.filters)),
      { seed: 1 },
    );
    expect(result.failed).toBe(true);
    expect(Object.keys(result.counterexample?.[0].filters ?? {})).toEqual(['text']);
  });
});
