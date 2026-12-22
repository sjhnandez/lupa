import * as fc from 'fast-check';

import { addDays, daysBetween } from '@/core/dates';
import {
  KINDS,
  LIMITS,
  METRICS,
  PERIOD_UNITS,
  WEEKDAYS,
  type Filters,
  type QuerySpec,
} from '@/core/spec';

/**
 * fast-check arbitraries for valid QuerySpecs (plan 7.3): every value they produce passes the
 * schema. Ids come from the lists given, so tests can make them known or unknown to a catalog.
 * The 500-spec property test (M1.6) uses them too.
 */

const dateBetween = (from: string, to: string) =>
  fc.integer({ min: 0, max: daysBetween(from, to) }).map((n) => addDays(from, n));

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

const periodBetween = (from: string, to: string) => {
  const date = dateBetween(from, to);
  return fc.oneof(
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
};

/** Any valid text filter, wildcards and accents included. */
const anyText = fc
  .string({ minLength: LIMITS.text.min, maxLength: LIMITS.text.max })
  .filter((t) => t.trim() === t && t !== '' && !/[\p{Cc}\p{Cf}]/u.test(t));

const ids = (pool: readonly string[]) =>
  fc.uniqueArray(fc.constantFrom(...pool), { minLength: 1, maxLength: Math.min(4, pool.length) });
const metric = fc.constantFrom(...METRICS);

export function querySpecArb(pools: {
  categories: readonly string[];
  merchants: readonly string[];
  accounts: readonly string[];
  /** Ranges fall between these dates. */
  dates?: { from: string; to: string };
  /** Amount bounds reach this many major units, with up to 3 decimals. */
  maxAmount?: number;
  /** Amount bounds to mix in, such as real transaction amounts, which test the bounds' edges. */
  amounts?: readonly number[];
  /** Text filters to mix in with random ones, such as pieces of real descriptors. */
  texts?: readonly string[];
  /**
   * How often each filter is set, out of 100. Unset, each is there five times in six (fast-check's
   * own odds), which leaves few specs that match any transaction.
   */
  filterPercent?: number;
}): fc.Arbitrary<QuerySpec> {
  const { dates = { from: '2022-01-01', to: '2031-12-29' }, maxAmount = 5_000_000 } = pools;
  const periodArb = periodBetween(dates.from, dates.to);
  const amount = fc.oneof(
    fc.integer({ min: 0, max: maxAmount }),
    fc.integer({ min: 0, max: maxAmount * 1000 }).map((n) => n / 1000),
    ...(pools.amounts ? [fc.constantFrom(...pools.amounts)] : []),
  );
  const text = pools.texts ? fc.oneof(fc.constantFrom(...pools.texts), anyText) : anyText;
  const filterArbs = {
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
    text,
    includeTransfers: fc.boolean(),
  };
  const percent = pools.filterPercent;
  /** Without fast-check's preference for extreme values, which would skew the odds. */
  const roll = fc.noBias(fc.integer({ min: 0, max: 99 }));
  const filters: fc.Arbitrary<Filters> =
    percent === undefined
      ? fc.record(filterArbs, { requiredKeys: [] })
      : fc
          .tuple(fc.record(filterArbs), fc.tuple(...Object.keys(filterArbs).map(() => roll)))
          // High rolls keep a filter, so that a failing case shrinks to fewer of them.
          .map(([all, rolls]) =>
            Object.fromEntries(
              Object.entries(all).filter((_, at) => (rolls[at] ?? 0) >= 100 - percent),
            ),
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
