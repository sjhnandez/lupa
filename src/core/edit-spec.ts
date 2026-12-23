import { addDays, daysBetween, daysInMonth, formatDate, parseDate } from './dates.ts';
import { currentMonth } from './default-spec.ts';
import { dataWindow, previousPeriod, resolvePeriod, type PeriodContext } from './period.ts';
import { LIMITS } from './spec-values.ts';
import type { Filters, Metric, Period, QuerySpec, View } from './spec.ts';

/**
 * How the controls change a spec (plan 4.5). Every function returns a new valid spec, following the
 * interpretation rules where a choice has to be filled in. Safe in the browser: no Zod.
 */

// Filters.

const isEmpty = (value: unknown): boolean =>
  value === undefined ||
  (Array.isArray(value) && value.length === 0) ||
  (typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.values(value).every(isEmpty));

/** Without keys that hold nothing, at any level: the schema refuses empty lists. */
function compact<T extends object>(value: T): T {
  // Dropping keys keeps the type only because every key it drops is optional. That holds for the
  // filters, its one use (`withFilters`); the type can't say so.
  // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- see above
  return Object.fromEntries(
    Object.entries(value)
      .filter(([, v]) => !isEmpty(v))
      .map(([k, v]: [string, unknown]) => [
        k,
        typeof v === 'object' && v !== null && !Array.isArray(v) ? compact(v) : v,
      ]),
  ) as T;
}

export type FilterChange = { [K in keyof Filters]?: Filters[K] | undefined };

/** The spec with some filters changed. A filter set to undefined, or to nothing, is removed. */
export function withFilters(spec: QuerySpec, change: FilterChange): QuerySpec {
  return { ...spec, filters: compact({ ...spec.filters, ...change }) };
}

/** How many filters are set, for "Filters (3)". One that is false changes nothing. */
export function countFilters(filters: Filters): number {
  return Object.values(filters).filter((value) => value !== false && !isEmpty(value)).length;
}

// Periods.

/** What a period can be compared with: the one just before it, or the same one a year earlier. */
export type ComparisonKind = 'before' | 'yearBefore';

function aYearBefore(date: string): string {
  const { year, month, day } = parseDate(date);
  const before = year - 1;
  return formatDate({ year: before, month, day: Math.min(day, daysInMonth(before, month)) });
}

/** How many whole calendar months a range covers, or 0 when it isn't made of whole ones. */
function wholeMonths(from: string, to: string): number {
  const a = parseDate(from);
  const b = parseDate(to);
  if (a.day !== 1 || b.day !== daysInMonth(b.year, b.month)) return 0;
  return (b.year - a.year) * 12 + b.month - a.month + 1;
}

const UNITS_IN_YEAR: Partial<Record<string, number>> = { month: 12, quarter: 4, year: 1 };

export function comparisonFor(period: Period, kind: ComparisonKind, ctx: PeriodContext): Period {
  const { from, to } = resolvePeriod(period, ctx);
  if (kind === 'yearBefore') {
    const units = period.type === 'relative' ? UNITS_IN_YEAR[period.unit] : undefined;
    if (
      period.type === 'relative' &&
      units !== undefined &&
      period.offset - units >= LIMITS.offset.min
    ) {
      const { unit, offset, span } = period;
      return { type: 'relative', unit, offset: offset - units, ...(span ? { span } : {}) };
    }
    return { type: 'range', from: aYearBefore(from), to: aYearBefore(to) };
  }

  const before = previousPeriod(period, ctx);
  if (before?.type === 'relative' && before.offset >= LIMITS.offset.min) {
    const { unit, offset, span = 1 } = before;
    return { type: 'relative', unit, offset, ...(span > 1 ? { span } : {}) };
  }
  if (before?.type === 'range') return before;
  const months = wholeMonths(from, to);
  const a = parseDate(from);
  const start =
    months > 0
      ? formatDate(monthsBefore(a.year, a.month, months))
      : addDays(from, -(daysBetween(from, to) + 1));
  return { type: 'range', from: start, to: addDays(from, -1) };
}

function monthsBefore(year: number, month: number, count: number) {
  const index = year * 12 + (month - 1) - count;
  return { year: Math.floor(index / 12), month: (((index % 12) + 12) % 12) + 1, day: 1 };
}

/** Which of the two a comparison is, if it covers the same days as one of them. */
export function comparisonKind(
  period: Period | undefined,
  other: Period,
  ctx: PeriodContext,
): ComparisonKind | null {
  if (period === undefined) return null;
  const days = (p: Period) => {
    const { from, to } = resolvePeriod(p, ctx);
    return `${from} ${to}`;
  };
  const kinds = ['before', 'yearBefore'] as const;
  return kinds.find((kind) => days(comparisonFor(period, kind, ctx)) === days(other)) ?? null;
}

/**
 * A new period. A comparison with the one before, or a year earlier, moves along with it. Nothing can be
 * compared with all dates, so without a period a comparison goes back to this month.
 */
export function withPeriod(
  spec: QuerySpec,
  wanted: Period | undefined,
  ctx: PeriodContext,
): QuerySpec {
  const period = spec.view.kind === 'compare' ? (wanted ?? currentMonth(ctx.today)) : wanted;
  const next = withFilters(spec, { period });
  if (spec.view.kind !== 'compare' || period === undefined) return next;
  if (wanted === undefined) return withComparison(next, 'before', ctx);
  const kind = comparisonKind(spec.filters.period, spec.view.with, ctx);
  return kind === null
    ? next
    : { ...next, view: { ...spec.view, with: comparisonFor(period, kind, ctx) } };
}

/** Compares with another period. A link can compare all dates; from there it starts with this month. */
export function withComparison(
  spec: QuerySpec,
  kind: ComparisonKind,
  ctx: PeriodContext,
): QuerySpec {
  if (spec.view.kind !== 'compare') return spec;
  const period = spec.filters.period ?? currentMonth(ctx.today);
  return {
    ...withFilters(spec, { period }),
    view: { ...spec.view, with: comparisonFor(period, kind, ctx) },
  };
}

/** The comparisons that differ: the year before this one is also a year earlier. */
export function comparisonKinds(period: Period | undefined, ctx: PeriodContext): ComparisonKind[] {
  const of = period ?? currentMonth(ctx.today);
  const yearBefore = comparisonFor(of, 'yearBefore', ctx);
  return comparisonKind(of, yearBefore, ctx) === 'before' ? ['before'] : ['before', 'yearBefore'];
}

/** Without any filter, in the same view. */
export function withoutFilters(spec: QuerySpec, ctx: PeriodContext): QuerySpec {
  return withPeriod({ ...spec, filters: {} }, undefined, ctx);
}

/** As wide as a comparison gets: with 90 days more before them, well inside the data. */
const WIDE: Period = { type: 'last_n_days', n: 90 };

/**
 * The same query over more days, for one that finds nothing. Null when there are no more.
 *
 * It goes to all dates at once, so if there is still nothing, the dates aren't why. A comparison needs two
 * periods with data: the last 90 days, if they include its own, and the 90 before.
 */
export function widened(spec: QuerySpec, ctx: PeriodContext): QuerySpec | null {
  const { period } = spec.filters;
  if (period === undefined) return null;
  const own = resolvePeriod(period, ctx);
  if (spec.view.kind !== 'compare') {
    const all = dataWindow(ctx.today);
    const hasAll = own.from <= all.from && own.to >= all.to;
    return hasAll ? null : withPeriod(spec, undefined, ctx);
  }
  if (own.from <= resolvePeriod(WIDE, ctx).from) return null;
  return withComparison(withFilters(spec, { period: WIDE }), 'before', ctx);
}

// Views.

/** The bucket of a trend when none is named (docs/interpretation-rules.md, Views). */
export function defaultBucket(
  period: Period | undefined,
  ctx: PeriodContext,
): 'day' | 'week' | 'month' {
  if (period === undefined) return 'month';
  const { from, to } = resolvePeriod(period, ctx);
  const days = daysBetween(from, to) + 1;
  return days <= 31 ? 'day' : days <= 184 ? 'week' : 'month';
}

/** "By category" means the parents, or the children when one parent is all there is. */
function defaultGroup(
  filters: Filters,
  parents: ReadonlySet<string>,
): 'category' | 'parent_category' {
  const included = filters.categories?.include ?? [];
  return included.length === 1 && parents.has(included[0] ?? '') ? 'category' : 'parent_category';
}

/**
 * Another kind of view of the same transactions. The metric and the grouping stay when the new view has
 * them. A comparison needs a period, so without one it compares this month with the last.
 */
export function withView(
  spec: QuerySpec,
  kind: View['kind'],
  ctx: PeriodContext,
  parents: ReadonlySet<string>,
): QuerySpec {
  const { view, filters } = spec;
  if (view.kind === kind) return spec;
  const metric: Metric = 'metric' in view ? view.metric : 'sum';
  const by = 'by' in view && view.by !== undefined && view.by !== 'none' ? view.by : null;

  switch (kind) {
    case 'list':
      return { ...spec, view: { kind } };
    case 'total':
      return { ...spec, view: { kind, metric } };
    case 'breakdown':
      return { ...spec, view: { kind, metric, by: by ?? defaultGroup(filters, parents) } };
    case 'trend':
      return { ...spec, view: { kind, metric, bucket: defaultBucket(filters.period, ctx) } };
    case 'compare': {
      const period = filters.period ?? currentMonth(ctx.today);
      const group = by === 'account' || by === 'weekday' ? null : by;
      return {
        ...withFilters(spec, { period }),
        view: {
          kind,
          metric,
          with: comparisonFor(period, 'before', ctx),
          ...(group ? { by: group } : {}),
        },
      };
    }
  }
}

type ListSort = NonNullable<Extract<View, { kind: 'list' }>['sort']>;

/** The order of a list: newest first unless the spec says otherwise. */
export const listSort = (view: Extract<View, { kind: 'list' }>): ListSort =>
  view.sort ?? { by: 'date', dir: 'desc' };

/**
 * A list sorted from a table header. The first time a column goes the way people mean it: the newest, the
 * largest, or A to Z. Again turns it around.
 */
export function withSort(spec: QuerySpec, by: ListSort['by']): QuerySpec {
  if (spec.view.kind !== 'list') return spec;
  const now = listSort(spec.view);
  const first = by === 'merchant' ? 'asc' : 'desc';
  const dir = now.by !== by ? first : now.dir === 'asc' ? 'desc' : 'asc';
  const { limit } = spec.view;
  return {
    ...spec,
    view: {
      kind: 'list',
      ...(by === 'date' && dir === 'desc' ? {} : { sort: { by, dir } }),
      ...(limit === undefined ? {} : { limit }),
    },
  };
}

// Categories. A parent in a filter stands for all its children.

export type CategoryNode = { id: string; parentId: string | null };

const childrenOf = (id: string, tree: readonly CategoryNode[]) =>
  tree.filter((c) => c.parentId === id).map((c) => c.id);

/** Whether a category is chosen: itself, through its parent, or only some of its children. */
export function categoryState(
  chosen: readonly string[],
  id: string,
  tree: readonly CategoryNode[],
): 'on' | 'some' | 'off' {
  const parentId = tree.find((c) => c.id === id)?.parentId;
  if (chosen.includes(id) || (parentId != null && chosen.includes(parentId))) return 'on';
  return childrenOf(id, tree).some((child) => chosen.includes(child)) ? 'some' : 'off';
}

/**
 * Turns a category on or off. Choosing a parent takes the place of its children, and choosing every
 * child becomes the parent. Turning off one child of a chosen parent leaves the others. The result is
 * in the catalog's order, so the same choice always gives the same URL.
 */
export function toggleCategory(
  chosen: readonly string[],
  id: string,
  tree: readonly CategoryNode[],
): string[] {
  const parentId = tree.find((c) => c.id === id)?.parentId ?? null;
  const next = new Set(chosen);
  const on = categoryState(chosen, id, tree) === 'on';

  if (parentId === null) {
    for (const child of childrenOf(id, tree)) next.delete(child);
    if (on) next.delete(id);
    else next.add(id);
  } else {
    const siblings = childrenOf(parentId, tree);
    if (next.delete(parentId)) for (const sibling of siblings) next.add(sibling);
    if (on) next.delete(id);
    else next.add(id);
    if (siblings.every((sibling) => next.has(sibling))) {
      for (const sibling of siblings) next.delete(sibling);
      next.add(parentId);
    }
  }
  return tree.filter((c) => next.has(c.id)).map((c) => c.id);
}
