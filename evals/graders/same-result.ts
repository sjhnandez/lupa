import { execute } from '@/core/engine';
import {
  comparedRanges,
  coveredRange,
  DEFAULT_GROUPS,
  groupSort,
  transfersIncluded,
  type Change,
  type CoveredRange,
  type QueryContext,
} from '@/core/query';
import type { QuerySpec, View } from '@/core/spec';
import { queryContext, type DatasetId } from '@/data/catalog';
import type { Locale } from '@/i18n/routing';
import type { Difference } from '@/server/eval-report';

import { generated } from '../../test/helpers/answers';

/**
 * Whether two queries give the same answer (plan 9.3): both run on the reference engine, over the data as
 * of the case's date. There are many ways to write a right query, and only one right answer.
 */

export type About = { dataset: DatasetId; today: string; locale: Locale };

const context = ({ dataset, today, locale }: About): QueryContext =>
  queryContext(dataset, today, locale);

const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const byKey = <T extends { key: string }>(items: readonly T[]) =>
  items.toSorted((a, b) => byText(a.key, b.key));

/** What two answers must share, as text. A list keeps its order only when `ordered`. */
function answerOf(spec: QuerySpec, about: About, ordered: boolean): string {
  const ctx = context(about);
  const rows = generated(about.dataset, about.today);
  const result = execute(spec, ctx, rows);
  const metric = spec.view.kind === 'list' ? undefined : spec.view.metric;
  const sides = ({ current, previous }: Change) => [current.value, previous.value];
  const seen = (() => {
    switch (result.kind) {
      case 'list': {
        const ids = result.rows.map(({ id }) => id);
        for (let page = 1; ; page++) {
          const next = execute(spec, ctx, rows, { page });
          if (next.kind !== 'list' || next.rows.length === 0) break;
          ids.push(...next.rows.map(({ id }) => id));
        }
        return ordered ? ids : ids.sort();
      }
      case 'total':
        return result.value;
      case 'breakdown':
        return {
          items: byKey(result.items).map(({ key, value }) => [key, value]),
          other: result.other && [result.other.groups, result.other.value],
        };
      case 'trend':
        return result.buckets.map(({ start, value }) => [start, value]);
      case 'compare':
        return {
          total: sides(result.total),
          items: result.items && byKey(result.items).map((item) => [item.key, sides(item)]),
          other: result.other && [result.other.groups, sides(result.other)],
        };
    }
  })();
  return JSON.stringify([result.kind, metric, seen]);
}

/** Whether `actual` answers what `expected` does. Both must be valid specs of the dataset. */
export function sameResult(expected: QuerySpec, actual: QuerySpec, about: About): boolean {
  const { view } = expected;
  const ordered = view.kind === 'list' && (view.sort !== undefined || view.limit !== undefined);
  return answerOf(expected, about, ordered) === answerOf(actual, about, ordered);
}

const NONE = '—';
const days = (range: CoveredRange | null) => (range ? `${range.from} – ${range.to}` : NONE);
const list = (values: readonly string[] | undefined) => values?.toSorted().join(', ') ?? NONE;
const text = (value: string | number | undefined) => (value === undefined ? NONE : String(value));

function viewFields(view: View): Record<string, string> {
  switch (view.kind) {
    case 'list': {
      const { by, dir } = view.sort ?? { by: 'date', dir: 'desc' };
      return { 'view.sort': `${by} ${dir}`, 'view.limit': text(view.limit) };
    }
    case 'total':
      return { 'view.metric': view.metric };
    case 'breakdown':
      return {
        'view.metric': view.metric,
        'view.by': view.by,
        'view.sort': groupSort(view),
        'view.limit': text(view.limit ?? DEFAULT_GROUPS),
      };
    case 'trend':
      return { 'view.metric': view.metric, 'view.bucket': view.bucket };
    case 'compare': {
      const by = view.by ?? 'none';
      return {
        'view.metric': view.metric,
        'view.by': by,
        'view.limit': by === 'none' ? NONE : text(view.limit ?? DEFAULT_GROUPS),
      };
    }
  }
}

/**
 * A spec as one text per field, however it was written: periods as the days with data they cover, lists
 * sorted, defaults filled in.
 */
export function normalized(spec: QuerySpec, about: About): Record<string, string> {
  const ctx = context(about);
  const { filters, view } = spec;
  const { categories, merchants, amount } = filters;
  const compared =
    view.kind === 'compare' ? comparedRanges(filters.period, view.with, ctx) : undefined;
  return {
    view: view.kind,
    ...viewFields(view),
    period: days(compared ? compared.main : coveredRange(filters.period, ctx)),
    ...(compared && { 'view.with': days(compared.comparison) }),
    'categories.include': list(categories?.include),
    'categories.exclude': list(categories?.exclude),
    'merchants.include': list(merchants?.include),
    'merchants.exclude': list(merchants?.exclude),
    accounts: list(filters.accounts),
    kinds: list(filters.kinds),
    direction: filters.direction ?? 'both',
    'amount.min': text(amount?.min),
    'amount.max': text(amount?.max),
    weekdays: list(filters.weekdays),
    text: text(filters.text),
    transfers: transfersIncluded(filters, ctx) ? 'yes' : 'no',
  };
}

/** The fields where two specs part once both are normalized. */
export function diffSpecs(expected: QuerySpec, actual: QuerySpec, about: About): Difference[] {
  const [wanted, got] = [normalized(expected, about), normalized(actual, about)];
  return [...new Set([...Object.keys(wanted), ...Object.keys(got)])].flatMap((field) => {
    const difference = {
      field,
      expected: wanted[field] ?? NONE,
      actual: got[field] ?? NONE,
    };
    return difference.expected === difference.actual ? [] : [difference];
  });
}
