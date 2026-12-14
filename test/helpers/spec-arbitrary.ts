import fc from 'fast-check';

import { KINDS, LIMITS, METRICS, PERIOD_UNITS, WEEKDAYS, type QuerySpec } from '@/core/spec';

/**
 * fast-check arbitraries for valid QuerySpecs (plan 7.3): every value they produce passes the
 * schema. Ids come from the lists given, so tests can make them known or unknown to a catalog.
 * The 500-spec property test (M1.6) uses them too.
 */

const date = fc
  .integer({ min: 0, max: 3650 })
  .map((n) => new Date(Date.UTC(2022, 0, 1) + n * 86_400_000).toISOString().slice(0, 10));

/** A relative period never runs past the current unit: offset + span − 1 ≤ 0. */
const relativeArb = fc.integer({ min: LIMITS.offset.min, max: LIMITS.offset.max }).chain((offset) =>
  fc.record(
    {
      type: fc.constant('relative' as const),
      unit: fc.constantFrom(...PERIOD_UNITS),
      offset: fc.constant(offset),
      span: fc.integer({ min: LIMITS.span.min, max: Math.min(LIMITS.span.max, 1 - offset) }),
      toDate: fc.boolean(),
    },
    { requiredKeys: ['type', 'unit', 'offset'] },
  ),
);

export const periodArb = fc.oneof(
  relativeArb,
  fc.record({
    type: fc.constant('last_n_days' as const),
    n: fc.integer({ min: LIMITS.lastNDays.min, max: LIMITS.lastNDays.max }),
  }),
  fc
    .tuple(date, fc.option(date, { nil: undefined }))
    .map(([a, b]) =>
      b === undefined
        ? { type: 'range' as const, from: a }
        : { type: 'range' as const, from: a < b ? a : b, to: a < b ? b : a },
    ),
);

const ids = (pool: readonly string[]) =>
  fc.uniqueArray(fc.constantFrom(...pool), { minLength: 1, maxLength: Math.min(4, pool.length) });
const amount = fc.integer({ min: 0, max: 5_000_000 });
const metric = fc.constantFrom(...METRICS);

export function querySpecArb(pools: {
  categories: readonly string[];
  merchants: readonly string[];
  accounts: readonly string[];
}): fc.Arbitrary<QuerySpec> {
  const filters = fc.record(
    {
      period: periodArb,
      categories: fc.record(
        { include: ids(pools.categories), exclude: ids(pools.categories) },
        {
          requiredKeys: [],
        },
      ),
      merchants: fc.record(
        { include: ids(pools.merchants), exclude: ids(pools.merchants) },
        {
          requiredKeys: [],
        },
      ),
      accounts: ids(pools.accounts),
      kinds: fc.uniqueArray(fc.constantFrom(...KINDS), { minLength: 1 }),
      direction: fc.constantFrom('out' as const, 'in' as const),
      amount: fc
        .tuple(fc.option(amount, { nil: undefined }), fc.option(amount, { nil: undefined }))
        .map(([a, b]) =>
          a !== undefined && b !== undefined
            ? { min: Math.min(a, b), max: Math.max(a, b) }
            : { min: a, max: b },
        ),
      weekdays: fc.uniqueArray(fc.constantFrom(...WEEKDAYS), { minLength: 1 }),
      text: fc
        .string({ minLength: LIMITS.text.min, maxLength: LIMITS.text.max })
        .filter((t) => t.trim() === t && t !== '' && !/[\p{Cc}\p{Cf}]/u.test(t)),
      includeTransfers: fc.boolean(),
    },
    { requiredKeys: [] },
  );
  const view = fc.oneof(
    fc.record(
      {
        kind: fc.constant('list' as const),
        sort: fc.record({
          by: fc.constantFrom('date' as const, 'amount' as const, 'merchant' as const),
          dir: fc.constantFrom('asc' as const, 'desc' as const),
        }),
        limit: fc.integer({ min: LIMITS.listLimit.min, max: LIMITS.listLimit.max }),
      },
      { requiredKeys: ['kind'] },
    ),
    fc.record({ kind: fc.constant('total' as const), metric }),
    fc.record(
      {
        kind: fc.constant('breakdown' as const),
        metric,
        by: fc.constantFrom(
          'category' as const,
          'parent_category' as const,
          'merchant' as const,
          'account' as const,
          'weekday' as const,
        ),
        sort: fc.constantFrom('value_desc' as const, 'value_asc' as const, 'label' as const),
        limit: fc.integer({ min: LIMITS.groupLimit.min, max: LIMITS.groupLimit.max }),
      },
      { requiredKeys: ['kind', 'metric', 'by'] },
    ),
    fc.record({
      kind: fc.constant('trend' as const),
      metric,
      bucket: fc.constantFrom('day' as const, 'week' as const, 'month' as const),
    }),
    fc.record(
      {
        kind: fc.constant('compare' as const),
        metric,
        with: periodArb,
        by: fc.constantFrom(
          'none' as const,
          'category' as const,
          'parent_category' as const,
          'merchant' as const,
        ),
        limit: fc.integer({ min: LIMITS.groupLimit.min, max: LIMITS.groupLimit.max }),
      },
      { requiredKeys: ['kind', 'metric', 'with'] },
    ),
  );
  return fc.record({ v: fc.constant(1 as const), filters, view });
}
