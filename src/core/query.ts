import type { Locale } from './describe.ts';
import {
  alignComparison,
  dataWindow,
  previousPeriod,
  resolvePeriod,
  type Alignment,
  type DateRange,
  type PeriodContext,
} from './period.ts';
import type { Filters, Kind, Metric, Period, View } from './spec.ts';

/**
 * What a QuerySpec means, for both implementations (plan 7.5, ADR 0005): the SQL compiler
 * (compile.ts) and the in-memory reference engine (engine.ts). Only definitions live here: the
 * days a query covers, when transfers count, amount bounds, and how a metric is read from an
 * aggregate. Filtering, grouping, ranking and bucketing are written twice, once in SQL and once
 * in TypeScript, so the property test compares two implementations and not one with itself.
 */

/** A row of `transactions`, as the generator produces it and Postgres stores it. */
export type QueryTransaction = {
  id: string;
  datasetId: string;
  accountId: string;
  /** YYYY-MM-DD, local to the dataset. */
  postedOn: string;
  merchantId: string;
  descriptor: string;
  /** Signed minor units: money out is negative. */
  amountMinor: number;
  categoryId: string;
  kind: Kind;
  refTxnId: string | null;
};

export type QueryContext = PeriodContext & {
  datasetId: string;
  /** Orders category and account names when a breakdown is sorted by name. */
  locale: Locale;
  /** Parents (parentId null) and children. Transactions carry child ids only. */
  categories: readonly {
    id: string;
    parentId: string | null;
    flow: 'expense' | 'income' | 'transfer';
    nameEn: string;
    nameEs: string;
  }[];
  accounts: readonly { id: string; nameEn: string; nameEs: string }[];
  /** The dataset's merchants. For `sortName`, the SQL reads the column instead. */
  merchants: ReadonlyMap<string, { sortName: string; categoryId: string }>;
};

export const PAGE_SIZE = 50;
/** Far past any list: a window holds about 3,000 transactions. */
export const MAX_PAGE = 1000;
/** Groups shown before "Other" when the spec gives no limit. */
export const DEFAULT_GROUPS = 10;

// Days.

/** Days a query covers. `truncated`: the period starts before the first day with data. */
export type CoveredRange = DateRange & { truncated: boolean };

/** The part of a range that has data, or null if none of it does. */
function covered(range: DateRange | null, ctx: PeriodContext): CoveredRange | null {
  if (range === null) return null;
  const data = dataWindow(ctx.today);
  const from = range.from > data.from ? range.from : data.from;
  const to = range.to < data.to ? range.to : data.to;
  return from <= to ? { from, to, truncated: range.from < data.from } : null;
}

/** The days a spec's period covers: every day with data when it has no period. */
export function coveredRange(period: Period | undefined, ctx: PeriodContext): CoveredRange | null {
  return covered(period ? resolvePeriod(period, ctx) : dataWindow(ctx.today), ctx);
}

export type ComparedRanges = Omit<Alignment, 'main' | 'comparison'> & {
  main: CoveredRange | null;
  comparison: CoveredRange | null;
};

/** The two ranges of a comparison, aligned (period.ts) and cut to the days with data. */
export function comparedRanges(
  main: Period | undefined,
  comparison: Period,
  ctx: PeriodContext,
): ComparedRanges {
  if (main === undefined) {
    const { from, to } = resolvePeriod(comparison, ctx);
    return {
      main: coveredRange(undefined, ctx),
      comparison: coveredRange(comparison, ctx),
      inProgress: from <= ctx.today && ctx.today <= to,
      shortened: null,
    };
  }
  const aligned = alignComparison(main, comparison, ctx);
  return {
    ...aligned,
    main: covered(aligned.main, ctx),
    comparison: covered(aligned.comparison, ctx),
  };
}

/**
 * The stat tiles' ranges (plan 7.6): the spec's period and, for a period relative to today, the
 * one before it, aligned as a comparison is.
 */
export function statRanges(
  period: Period | undefined,
  ctx: PeriodContext,
): { range: CoveredRange | null; compared: ComparedRanges | null } {
  const previous = previousPeriod(period, ctx);
  return {
    range: coveredRange(period, ctx),
    compared: previous && comparedRanges(period, previous, ctx),
  };
}

// Filters.

/**
 * Transfers between the person's own accounts are left out unless the spec asks for them
 * (plan 5): with `includeTransfers`, or by naming them, as a kind, a category or a merchant
 * that only has transfers ("Credit card payment").
 */
export function transfersIncluded(filters: Filters, ctx: QueryContext): boolean {
  if (filters.includeTransfers === true || filters.kinds?.includes('transfer')) return true;
  const named = new Set([
    ...(filters.categories?.include ?? []),
    ...(filters.merchants?.include ?? []).map((id) => ctx.merchants.get(id)?.categoryId),
  ]);
  return ctx.categories.some((c) => c.flow === 'transfer' && named.has(c.id));
}

/**
 * Inclusive bounds in major units as whole minor units: the smallest and largest amounts that
 * satisfy them. Rounding to 4 decimals first keeps 1.1 × 100 = 110.00000000000001 from
 * becoming 111.
 */
export function amountBounds(amount: Filters['amount']): { min?: number; max?: number } {
  const minor = (major: number) => Number((major * 100).toFixed(4));
  return {
    ...(amount?.min === undefined ? {} : { min: Math.ceil(minor(amount.min)) }),
    ...(amount?.max === undefined ? {} : { max: Math.floor(minor(amount.max)) }),
  };
}

// Measures. Every metric is over absolute amounts (plan 7.3).

export type Aggregate = { count: number; sumMinor: number; maxMinor: number | null };

export function combine(aggregates: readonly Aggregate[]): Aggregate {
  return aggregates.reduce<Aggregate>(
    (a, b) => ({
      count: a.count + b.count,
      sumMinor: a.sumMinor + b.sumMinor,
      maxMinor:
        a.maxMinor === null || (b.maxMinor !== null && b.maxMinor > a.maxMinor)
          ? b.maxMinor
          : a.maxMinor,
    }),
    { count: 0, sumMinor: 0, maxMinor: null },
  );
}

/** A metric's value: minor units, or a number of transactions for `count`. */
export type Measure = { value: number | null; count: number };

/**
 * Reads a metric from an aggregate. An average is rounded to a whole minor unit, half up. With no
 * transactions, the sum and the count are 0, but there is no average or maximum.
 */
export function measure(metric: Metric, { count, sumMinor, maxMinor }: Aggregate): Measure {
  const value = {
    sum: sumMinor,
    count,
    avg: count === 0 ? null : Math.round(sumMinor / count),
    max: maxMinor,
  }[metric];
  return { value, count };
}

// Views.

type BreakdownView = Extract<View, { kind: 'breakdown' }>;

/** Largest first, unless the spec says otherwise; an unlimited weekday breakdown keeps the week's order. */
export function groupSort(view: BreakdownView): NonNullable<BreakdownView['sort']> {
  if (view.sort !== undefined) return view.sort;
  return view.by === 'weekday' && view.limit === undefined ? 'label' : 'value_desc';
}

/** Where a page of a list starts and how many rows it holds, inside the spec's limit if any. */
export function pageBounds(
  limit: number | undefined,
  page: number,
): { offset: number; size: number } {
  if (!Number.isInteger(page) || page < 0 || page > MAX_PAGE) {
    throw new RangeError(`Not a page: ${String(page)}`);
  }
  const offset = page * PAGE_SIZE;
  return { offset, size: Math.max(0, Math.min(PAGE_SIZE, (limit ?? Infinity) - offset)) };
}

// Results: keys and numbers only. M1.7 turns them into the labelled QueryResult.

/** The groups past the limit, as one. */
export type OtherGroups<T> = T & { groups: number };
export type Change = { current: Measure; previous: Measure };

export type ListResult = {
  kind: 'list';
  range: CoveredRange | null;
  page: number;
  rows: Omit<QueryTransaction, 'datasetId'>[];
  /** Every matching transaction, not only this page or the spec's limit. */
  count: number;
  outMinor: number;
  inMinor: number;
};
export type TotalResult = { kind: 'total'; range: CoveredRange | null } & Measure;
export type BreakdownResult = {
  kind: 'breakdown';
  range: CoveredRange | null;
  items: ({ key: string } & Measure)[];
  other: OtherGroups<Measure> | null;
  /** All groups together, for shares. */
  total: Measure;
};
export type TrendResult = {
  kind: 'trend';
  range: CoveredRange | null;
  /** Every bucket in the range, empty ones included; `start` can precede the range. */
  buckets: ({ start: string } & Measure)[];
};
export type CompareResult = {
  kind: 'compare';
  ranges: ComparedRanges;
  total: Change;
  /** Null when the comparison isn't grouped; otherwise the biggest absolute changes first. */
  items: ({ key: string } & Change)[] | null;
  other: OtherGroups<Change> | null;
};
export type EngineResult = ListResult | TotalResult | BreakdownResult | TrendResult | CompareResult;

/** Money in each direction, in absolute minor units, and the number of transactions. */
export type Flow = { outMinor: number; inMinor: number; count: number };
export type StatsResult = {
  range: CoveredRange | null;
  current: Flow;
  /** For a period relative to today: the one before it, and the ranges compared. */
  previous: { flow: Flow; ranges: ComparedRanges } | null;
};
