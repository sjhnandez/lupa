import { weekday } from './dates.ts';
import { bucketStarts, unitStart, type DateRange } from './period.ts';
import {
  amountBounds,
  combine,
  comparedRanges,
  coveredRange,
  DEFAULT_GROUPS,
  groupSort,
  measure,
  pageBounds,
  statRanges,
  transfersIncluded,
  type Aggregate,
  type BreakdownResult,
  type CompareResult,
  type EngineResult,
  type Flow,
  type ListResult,
  type QueryContext,
  type QueryTransaction,
  type StatsResult,
} from './query.ts';
import { foldCase, sortName } from './search-text.ts';
import { WEEKDAYS, type Filters, type Metric, type QuerySpec, type View } from './spec.ts';

/**
 * `execute(spec, ctx, rows)` (plan 7.5, ADR 0005): the reference engine. It answers a spec over
 * rows in memory, plainly, and the SQL compiler must give identical results (the property test
 * in compile.int.test.ts). The evals and the fake AI use it too. Specs have passed validateSpec.
 */

type Row = QueryTransaction;
type GroupBy = Extract<View, { kind: 'breakdown' }>['by'];
type Compare<T> = (a: T, b: T) => number;

const byText: Compare<string> = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const size = (row: Row) => Math.abs(row.amountMinor);
const within = (range: DateRange | null, row: Row) =>
  range !== null && range.from <= row.postedOn && row.postedOn <= range.to;
const merchantName = (ctx: QueryContext, id: string) => ctx.merchants.get(id)?.sortName ?? '';
const dayOfWeek = (date: string) => WEEKDAYS[(weekday(date) + 6) % 7] ?? 'mon';

function aggregate(rows: readonly Row[]): Aggregate {
  return combine(rows.map((r) => ({ count: 1, sumMinor: size(r), maxMinor: size(r) })));
}

/** The spec's filters except its period, as one test per row. */
function matcher(filters: Filters, ctx: QueryContext): (row: Row) => boolean {
  const parents = new Map(ctx.categories.map((c) => [c.id, c.parentId]));
  const inCategories = (row: Row, ids: readonly string[]) =>
    ids.includes(row.categoryId) || ids.includes(parents.get(row.categoryId) ?? '');
  const transfers = transfersIncluded(filters, ctx);
  const { min = 0, max = Infinity } = amountBounds(filters.amount);
  const text = filters.text === undefined ? undefined : foldCase(filters.text);
  const { categories, merchants, accounts, kinds, direction, weekdays } = filters;

  return (row) =>
    row.datasetId === ctx.datasetId &&
    (transfers || row.kind !== 'transfer') &&
    (!categories?.include || inCategories(row, categories.include)) &&
    (!categories?.exclude || !inCategories(row, categories.exclude)) &&
    (!merchants?.include || merchants.include.includes(row.merchantId)) &&
    (!merchants?.exclude || !merchants.exclude.includes(row.merchantId)) &&
    (!accounts || accounts.includes(row.accountId)) &&
    (!kinds || kinds.includes(row.kind)) &&
    (direction === undefined ||
      (direction === 'out' ? row.amountMinor < 0 : row.amountMinor > 0)) &&
    size(row) >= min &&
    size(row) <= max &&
    (!weekdays || weekdays.includes(dayOfWeek(row.postedOn))) &&
    (text === undefined || foldCase(row.descriptor).includes(text));
}

function list(
  view: Extract<View, { kind: 'list' }>,
  rows: Row[],
  ctx: QueryContext,
  page: number,
): Omit<ListResult, 'range'> {
  const { by, dir } = view.sort ?? { by: 'date', dir: 'desc' };
  const sign = dir === 'asc' ? 1 : -1;
  // Ties: the newest first, unless the list itself runs oldest first.
  const newest: Compare<Row> = (a, b) => byText(b.postedOn, a.postedOn) || byText(b.id, a.id);
  const order: Record<typeof by, Compare<Row>> = {
    date: (a, b) => sign * -newest(a, b),
    amount: (a, b) => sign * (size(a) - size(b)) || newest(a, b),
    merchant: (a, b) =>
      sign * byText(merchantName(ctx, a.merchantId), merchantName(ctx, b.merchantId)) ||
      newest(a, b),
  };
  const { offset, size: length } = pageBounds(view.limit, page);
  return {
    kind: 'list',
    page,
    rows: [...rows]
      .sort(order[by])
      .slice(offset, offset + length)
      .map((row) => ({
        id: row.id,
        accountId: row.accountId,
        postedOn: row.postedOn,
        merchantId: row.merchantId,
        descriptor: row.descriptor,
        amountMinor: row.amountMinor,
        categoryId: row.categoryId,
        kind: row.kind,
        refTxnId: row.refTxnId,
      })),
    count: rows.length,
    outMinor: aggregate(rows.filter((r) => r.amountMinor < 0)).sumMinor,
    inMinor: aggregate(rows.filter((r) => r.amountMinor > 0)).sumMinor,
  };
}

/** The group a row falls in. */
function groupKey(by: GroupBy, ctx: QueryContext): (row: Row) => string {
  const parents = new Map(ctx.categories.map((c) => [c.id, c.parentId]));
  return {
    category: (row: Row) => row.categoryId,
    parent_category: (row: Row) => parents.get(row.categoryId) ?? row.categoryId,
    merchant: (row: Row) => row.merchantId,
    account: (row: Row) => row.accountId,
    weekday: (row: Row) => dayOfWeek(row.postedOn),
  }[by];
}

/** Compares group keys by what the reader sees: localized names, or the dataset's week. */
function byLabel(by: GroupBy, ctx: QueryContext): Compare<string> {
  if (by === 'weekday') {
    const week = ctx.weekStart === 'sun' ? ['sun', ...WEEKDAYS.slice(0, 6)] : [...WEEKDAYS];
    return (a, b) => week.indexOf(a) - week.indexOf(b);
  }
  if (by === 'merchant') {
    return (a, b) => byText(merchantName(ctx, a), merchantName(ctx, b));
  }
  const named = by === 'account' ? ctx.accounts : ctx.categories;
  const names = new Map(
    named.map((x) => [x.id, sortName(ctx.locale === 'es' ? x.nameEs : x.nameEn)]),
  );
  return (a, b) => byText(names.get(a) ?? '', names.get(b) ?? '');
}

/** Breaks ties between groups: Monday to Sunday, or the key itself. */
function byKey(by: GroupBy): Compare<string> {
  const days: readonly string[] = WEEKDAYS;
  return by === 'weekday' ? (a, b) => days.indexOf(a) - days.indexOf(b) : byText;
}

function breakdown(
  view: Extract<View, { kind: 'breakdown' }>,
  rows: Row[],
  ctx: QueryContext,
): Omit<BreakdownResult, 'range'> {
  const { metric, by } = view;
  const sort = groupSort(view);
  const label = byLabel(by, ctx);
  const key = byKey(by);
  const groups = [...Map.groupBy(rows, groupKey(by, ctx))]
    .map(([k, members]) => ({ key: k, all: aggregate(members) }))
    .sort((a, b) => {
      const difference = (measure(metric, a.all).value ?? 0) - (measure(metric, b.all).value ?? 0);
      const first =
        sort === 'label' ? label(a.key, b.key) : sort === 'value_asc' ? difference : -difference;
      return first || key(a.key, b.key);
    });
  const limit = view.limit ?? DEFAULT_GROUPS;
  const rest = groups.slice(limit);
  return {
    kind: 'breakdown',
    items: groups.slice(0, limit).map((g) => ({ key: g.key, ...measure(metric, g.all) })),
    other:
      rest.length === 0
        ? null
        : { groups: rest.length, ...measure(metric, combine(rest.map((g) => g.all))) },
    total: measure(metric, aggregate(rows)),
  };
}

function compare(
  view: Extract<View, { kind: 'compare' }>,
  filters: Filters,
  rows: Row[],
  ctx: QueryContext,
): CompareResult {
  const ranges = comparedRanges(filters.period, view.with, ctx);
  const change = (members: readonly Row[]) => ({
    current: measure(view.metric, aggregate(members.filter((r) => within(ranges.main, r)))),
    previous: measure(view.metric, aggregate(members.filter((r) => within(ranges.comparison, r)))),
  });
  const either = rows.filter((r) => within(ranges.main, r) || within(ranges.comparison, r));
  const base = { kind: 'compare' as const, ranges, total: change(either) };
  if (view.by === undefined || view.by === 'none') return { ...base, items: null, other: null };

  const by = view.by;
  const moved = ({ current, previous }: ReturnType<typeof change>) =>
    Math.abs((current.value ?? 0) - (previous.value ?? 0));
  const groups = [...Map.groupBy(either, groupKey(by, ctx))]
    .map(([key, members]) => ({ key, members, change: change(members) }))
    .sort((a, b) => moved(b.change) - moved(a.change) || byText(a.key, b.key));
  const limit = view.limit ?? DEFAULT_GROUPS;
  const rest = groups.slice(limit);
  return {
    ...base,
    items: groups.slice(0, limit).map((g) => ({ key: g.key, ...g.change })),
    other:
      rest.length === 0 ? null : { groups: rest.length, ...change(rest.flatMap((g) => g.members)) },
  };
}

export type ExecuteOptions = {
  /** Which page of a list, from 0. */
  page?: number;
};

export function execute(
  spec: QuerySpec,
  ctx: QueryContext,
  rows: readonly Row[],
  { page = 0 }: ExecuteOptions = {},
): EngineResult {
  const { filters, view } = spec;
  const matching = rows.filter(matcher(filters, ctx));
  if (view.kind === 'compare') return compare(view, filters, matching, ctx);

  const range = coveredRange(filters.period, ctx);
  const inRange = matching.filter((row) => within(range, row));
  const metricOf = (metric: Metric, members: readonly Row[]) => measure(metric, aggregate(members));
  switch (view.kind) {
    case 'list':
      return { ...list(view, inRange, ctx, page), range };
    case 'total':
      return { kind: 'total', range, ...metricOf(view.metric, inRange) };
    case 'breakdown':
      return { ...breakdown(view, inRange, ctx), range };
    case 'trend': {
      const buckets = Map.groupBy(inRange, (r) =>
        unitStart(r.postedOn, view.bucket, ctx.weekStart),
      );
      const starts = range === null ? [] : bucketStarts(range, view.bucket, ctx.weekStart);
      return {
        kind: 'trend',
        range,
        buckets: starts.map((start) => ({
          start,
          ...metricOf(view.metric, buckets.get(start) ?? []),
        })),
      };
    }
  }
}

function flow(rows: readonly Row[]): Flow {
  return {
    outMinor: aggregate(rows.filter((r) => r.amountMinor < 0)).sumMinor,
    inMinor: aggregate(rows.filter((r) => r.amountMinor > 0)).sumMinor,
    count: rows.length,
  };
}

/** The stat tiles over rows in memory; compileStats gives the same from SQL. */
export function executeStats(
  filters: Filters,
  ctx: QueryContext,
  rows: readonly Row[],
): StatsResult {
  const { range, compared } = statRanges(filters.period, ctx);
  const matching = rows.filter(matcher(filters, ctx));
  return {
    range,
    current: flow(matching.filter((row) => within(range, row))),
    previous: compared && {
      flow: flow(matching.filter((row) => within(compared.comparison, row))),
      ranges: compared,
    },
  };
}
