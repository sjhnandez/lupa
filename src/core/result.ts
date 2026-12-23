import type { DescribeDataset } from './describe.ts';
import { formatBucket, formatDateRange, type Locale } from './format.ts';
import { unitEnd } from './period.ts';
import {
  PAGE_SIZE,
  groupSort,
  type Change as Sides,
  type CoveredRange,
  type EngineResult,
  type Flow,
  type ListResult,
  type Measure,
  type StatsResult,
} from './query.ts';
import { WEEKDAYS } from './spec-values.ts';
import type { QuerySpec, View } from './spec.ts';

/**
 * `buildResult` (plan 7.6): what the interface shows, from an engine's raw result. It adds names in
 * the reader's language, shares and changes; amounts stay in minor units for format.ts. Code
 * computes every number here, and facts.ts hands the same ones to Explain.
 */

/** Days a result covers. `truncated`: its period starts before the first day with data. */
export type Days = CoveredRange & { label: string };

/**
 * A change between two periods. `relative` is a ratio of the previous value (0.12 is 12% more),
 * null when there is nothing to divide by.
 */
export type Change = { absolute: number; relative: number | null };

/** Whether values are amounts in minor units or numbers of transactions. */
export type Unit = 'money' | 'count';

export type Stats = Flow & {
  /** The whole period. A comparison's own `days` may be shorter, cut to match the other side. */
  days: Days | null;
  /**
   * The previous equivalent period, for a period relative to today. Absent when part of it has no
   * data, since comparing with half a period would mislead.
   */
  previous: (Flow & { days: Days; change: Record<keyof Flow, Change> }) | null;
};

export type ResultRow = ListResult['rows'][number] & {
  merchant: string;
  category: string;
  account: string;
};

export type GroupItem = { key: string; label: string; share: number | null } & Measure;
export type ChangeItem = { key: string; label: string; change: Change | null } & Sides;

export type ViewResult =
  | {
      kind: 'list';
      rows: ResultRow[];
      page: number;
      /** Pages of 50 rows, within the spec's limit. */
      pages: number;
      /** Every match, whatever the limit: how many, and their absolute amounts together. */
      count: number;
      sumMinor: number;
    }
  | ({ kind: 'total'; unit: Unit } & Measure)
  | {
      kind: 'breakdown';
      unit: Unit;
      sort: ReturnType<typeof groupSort>;
      items: GroupItem[];
      /** The groups past the limit, as one. */
      other: ({ label: string; groups: number; share: number | null } & Measure) | null;
      total: Measure;
    }
  | {
      kind: 'trend';
      unit: Unit;
      bucket: 'day' | 'week' | 'month';
      /** `partial`: the period covers only part of the bucket. */
      buckets: ({ start: string; label: string; partial: boolean } & Measure)[];
      /** Over the whole buckets, or over all of them when none is whole. */
      average: number | null;
    }
  | ({
      kind: 'compare';
      unit: Unit;
      /** The direction asked for, which tells whether more is good or bad. Null for both. */
      direction: 'in' | 'out' | null;
      currentDays: Days | null;
      previousDays: Days | null;
      /** One side is still under way: show both ranges. */
      inProgress: boolean;
      /** The finished side was cut to the same stretch as the one under way. */
      aligned: boolean;
      /** One side has no data, or starts before the data does, so this isn't a fair comparison. */
      partial: boolean;
      change: Change | null;
      items: ChangeItem[] | null;
      other: ({ label: string; groups: number; change: Change | null } & Sides) | null;
    } & Sides);

export type QueryResult = {
  /** Null when no day of the period has data. */
  days: Days | null;
  stats: Stats;
  view: ViewResult;
};

/** Nothing matches. A comparison can have something on its other side only. */
export const isEmpty = ({ stats, view }: QueryResult): boolean =>
  stats.count === 0 && !(view.kind === 'compare' && view.current.count + view.previous.count > 0);

const OTHER: Record<Locale, string> = { en: 'Other', es: 'Otros' };

/** The change between two values, or null when either side has none. */
export function changeBetween(current: number | null, previous: number | null): Change | null {
  if (current === null || previous === null) return null;
  const absolute = current - previous;
  return { absolute, relative: previous === 0 ? null : absolute / previous };
}

type Naming = { locale: Locale; dataset: DescribeDataset };

function days(range: CoveredRange | null, { locale, dataset }: Naming): Days | null {
  return range && { ...range, label: formatDateRange(range, locale, dataset) };
}

function stats({ range, current, previous }: StatsResult, naming: Naming): Stats {
  const tiles = { ...current, days: days(range, naming) };
  const ranges = previous?.ranges;
  const before = days(ranges?.comparison ?? null, naming);
  if (!previous || !before || before.truncated || !ranges?.main || ranges.main.truncated) {
    return { ...tiles, previous: null };
  }
  const change = (key: keyof Flow): Change => {
    const absolute = current[key] - previous.flow[key];
    return { absolute, relative: previous.flow[key] === 0 ? null : absolute / previous.flow[key] };
  };
  return {
    ...tiles,
    previous: {
      ...previous.flow,
      days: before,
      change: { outMinor: change('outMinor'), inMinor: change('inMinor'), count: change('count') },
    },
  };
}

/** A weekday's name: "Monday", "lunes". 2024-01-01 was a Monday. */
function weekdayName(key: string, locale: Locale): string {
  const date = new Date(Date.UTC(2024, 0, 1 + WEEKDAYS.findIndex((d) => d === key)));
  return new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' }).format(date);
}

/** Names groups in the reader's language. An id with no name falls back to itself. */
function namer(by: Extract<View, { kind: 'breakdown' }>['by'], { locale, dataset }: Naming) {
  return (key: string): string => {
    switch (by) {
      case 'category':
      case 'parent_category':
        return dataset.categoryName(key, locale) ?? key;
      case 'merchant':
        return dataset.merchantName(key) ?? key;
      case 'account':
        return dataset.accountName(key, locale) ?? key;
      case 'weekday':
        return weekdayName(key, locale);
    }
  };
}

function viewResult(spec: QuerySpec, result: EngineResult, naming: Naming): ViewResult {
  const { view } = spec;
  const { locale, dataset } = naming;
  const unit: Unit = view.kind !== 'list' && view.metric === 'count' ? 'count' : 'money';

  if (result.kind === 'list' && view.kind === 'list') {
    const listed = Math.min(result.count, view.limit ?? Infinity);
    return {
      kind: 'list',
      rows: result.rows.map((row) => ({
        ...row,
        merchant: dataset.merchantName(row.merchantId) ?? row.merchantId,
        category: dataset.categoryName(row.categoryId, locale) ?? row.categoryId,
        account: dataset.accountName(row.accountId, locale) ?? row.accountId,
      })),
      page: result.page,
      pages: Math.ceil(listed / PAGE_SIZE),
      count: result.count,
      sumMinor: result.outMinor + result.inMinor,
    };
  }
  if (result.kind === 'total') {
    return { kind: 'total', unit, value: result.value, count: result.count };
  }
  if (result.kind === 'breakdown' && view.kind === 'breakdown') {
    // Parts of a whole only make sense for sums and counts, not averages or maxima.
    const whole = view.metric === 'sum' || view.metric === 'count' ? result.total.value : null;
    const share = (value: number | null) => (value !== null && whole ? value / whole : null);
    const name = namer(view.by, naming);
    return {
      kind: 'breakdown',
      unit,
      sort: groupSort(view),
      items: result.items.map((item) => ({
        ...item,
        label: name(item.key),
        share: share(item.value),
      })),
      other: result.other && {
        ...result.other,
        label: OTHER[locale],
        share: share(result.other.value),
      },
      total: result.total,
    };
  }
  if (result.kind === 'trend' && view.kind === 'trend') {
    const { range } = result;
    const buckets = result.buckets.map((bucket) => ({
      ...bucket,
      // There are no buckets without a range.
      label: range ? formatBucket(bucket.start, view.bucket, range, locale, dataset) : '',
      partial:
        range !== null &&
        (bucket.start < range.from || unitEnd(bucket.start, view.bucket) > range.to),
    }));
    const whole = buckets.filter((b) => !b.partial);
    const values = (whole.length > 0 ? whole : buckets)
      .map((b) => b.value)
      .filter((value) => value !== null);
    const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
    // Whole minor units, or tenths of a transaction.
    const average = unit === 'money' ? Math.round(mean) : Math.round(mean * 10) / 10;
    return {
      kind: 'trend',
      unit,
      bucket: view.bucket,
      buckets,
      average: values.length === 0 ? null : average,
    };
  }
  if (result.kind === 'compare' && view.kind === 'compare') {
    const { main, comparison, inProgress, shortened } = result.ranges;
    const partial =
      main?.truncated === true ||
      comparison?.truncated === true ||
      (main === null) !== (comparison === null);
    // Days without data have no value. The engines' 0 would read as "nothing was spent".
    const known = (range: CoveredRange | null, side: Measure): Measure =>
      range === null ? { value: null, count: 0 } : side;
    const sides = (item: Sides) => {
      const current = known(main, item.current);
      const previous = known(comparison, item.previous);
      return { current, previous, change: changeBetween(current.value, previous.value) };
    };
    const name = view.by === undefined || view.by === 'none' ? null : namer(view.by, naming);
    return {
      kind: 'compare',
      unit,
      direction: spec.filters.direction ?? null,
      currentDays: days(main, naming),
      previousDays: days(comparison, naming),
      inProgress,
      aligned: shortened !== null,
      partial,
      ...sides(result.total),
      items:
        name &&
        (result.items?.map((item) => ({ key: item.key, label: name(item.key), ...sides(item) })) ??
          null),
      other: result.other && {
        label: OTHER[locale],
        groups: result.other.groups,
        ...sides(result.other),
      },
    };
  }
  throw new Error(`A ${result.kind} result can't answer a ${view.kind} view.`);
}

export function buildResult(
  spec: QuerySpec,
  result: EngineResult,
  statsResult: StatsResult,
  locale: Locale,
  dataset: DescribeDataset,
): QueryResult {
  const naming = { locale, dataset };
  return {
    days: days(result.kind === 'compare' ? result.ranges.main : result.range, naming),
    stats: stats(statsResult, naming),
    view: viewResult(spec, result, naming),
  };
}
