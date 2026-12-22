import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { type QuerySpec, QuerySpecSchema } from '@/core/spec';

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
  it.each([15, 40])('sets each filter %i times in 100', async (filterPercent) => {
    const runs = 4000;
    const specs = await fc.sample(querySpecArb({ ...pools, filterPercent }), {
      numRuns: runs,
      seed: 1,
    });
    for (const filter of FILTERS) {
      const share = (100 * specs.filter((s) => filter in s.filters).length) / runs;
      expect(Math.abs(share - filterPercent), `${filter}: ${share.toFixed(1)}%`).toBeLessThan(3);
    }
  });

  it('sets all of them or none at the ends, and stays valid', async () => {
    const keys = async (filterPercent: number) => {
      const specs = await fc.sample(querySpecArb({ ...pools, filterPercent }), {
        numRuns: 50,
        seed: 1,
      });
      return specs.map((spec) => {
        expect(QuerySpecSchema.safeParse(spec).error).toBeUndefined();
        return Object.keys(spec.filters).length;
      });
    };
    expect(new Set(await keys(0))).toEqual(new Set([0]));
    expect(new Set(await keys(100))).toEqual(new Set([FILTERS.length]));
  });

  it('shrinks a failing case to fewer filters', async () => {
    // fast-check 5 has no `check`: without the default plugins `assert` doesn't throw, and a
    // plugin of our own receives the run's details.
    let details: fc.RunDetails<[QuerySpec]> | undefined;
    await fc.assert(
      fc.property(querySpecArb({ ...pools, filterPercent: 50 }), (s) => !('text' in s.filters)),
      {
        seed: 1,
        noDefaultPlugins: true,
        plugins: [
          () => ({
            onAllRunsComplete: (run) => {
              details = run;
            },
          }),
        ],
      },
    );
    expect(details?.failed).toBe(true);
    expect(Object.keys(details?.counterexample?.[0].filters ?? {})).toEqual(['text']);
  });
});
