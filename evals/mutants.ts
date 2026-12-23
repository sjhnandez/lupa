import type { ParseResult } from '@/ai-contract/types';
import { addDays } from '@/core/dates';
import { previousPeriod, type PeriodContext } from '@/core/period';
import type { Filters, Period, QuerySpec, View } from '@/core/spec';
import { periodContext } from '@/data/catalog';

import type { ParseCase } from './cases';
import { rightAnswer } from './oracle';

/**
 * Five fakes that are wrong in one way each (plan 9.5, M4.3). They are what the evals are for: a grader that
 * lets one through would let the same mistake of a model through.
 */

/** The right answer, with its query changed. */
const changing =
  (change: (spec: QuerySpec, ctx: PeriodContext) => QuerySpec) =>
  (each: ParseCase): ParseResult => {
    const right = rightAnswer(each);
    if (right.kind !== 'query') return right;
    return { ...right, spec: change(right.spec, periodContext(each.dataset, each.today)) };
  };

/**
 * Loses one thing that was asked for, the most telling first. The period and what is left out have mutants of
 * their own.
 */
function dropFilter(filters: Filters): Filters {
  const { categories, merchants } = filters;
  if (categories?.include) return { ...filters, categories: onlyExcluded(categories) };
  if (merchants?.include) return { ...filters, merchants: onlyExcluded(merchants) };
  const key = (['amount', 'accounts', 'weekdays', 'text', 'kinds', 'direction'] as const).find(
    (each) => filters[each] !== undefined,
  );
  return key ? { ...filters, [key]: undefined } : filters;
}

type Sides = Filters['categories'];
const onlyExcluded = (sides: Sides): Sides => sides?.exclude && { exclude: sides.exclude };
const onlyIncluded = (sides: Sides): Sides => sides?.include && { include: sides.include };

/** The smallest for the largest, the oldest for the newest. */
function flipSort(view: View): View {
  switch (view.kind) {
    case 'list': {
      const { by, dir } = view.sort ?? { by: 'date', dir: 'desc' };
      return { ...view, sort: { by, dir: dir === 'asc' ? 'desc' : 'asc' } };
    }
    case 'breakdown':
      return { ...view, sort: view.sort === 'value_asc' ? 'value_desc' : 'value_asc' };
    case 'total':
    case 'trend':
    case 'compare':
      return view;
  }
}

/** The period before the one asked for; for given dates, 30 days earlier; for none, this month. */
function wrongPeriod(period: Period | undefined, ctx: PeriodContext): Period {
  const before = previousPeriod(period, ctx);
  if (before) return before;
  if (period?.type !== 'range') return { type: 'relative', unit: 'month', offset: 0 };
  const { from, to = ctx.today } = period;
  return { type: 'range', from: addDays(from, -30), to: addDays(to, -30) };
}

const forgetExclusions = (filters: Filters): Filters => ({
  ...filters,
  categories: onlyIncluded(filters.categories),
  merchants: onlyIncluded(filters.merchants),
});

/** What each answers a case. */
export const MUTANTS = {
  dropsAFilter: changing((spec) => ({ ...spec, filters: dropFilter(spec.filters) })),
  flipsTheSort: changing((spec) => ({ ...spec, view: flipSort(spec.view) })),
  picksTheWrongPeriod: changing((spec, ctx) => ({
    ...spec,
    filters: { ...spec.filters, period: wrongPeriod(spec.filters.period, ctx) },
  })),
  ignoresExclusions: changing((spec) => ({ ...spec, filters: forgetExclusions(spec.filters) })),
  answersOffTopic: (each) => {
    const right = rightAnswer(each);
    if (right.kind !== 'unsupported') return right;
    return { kind: 'query', spec: { v: 1, filters: {}, view: { kind: 'list' } } };
  },
} satisfies Record<string, (each: ParseCase) => ParseResult>;
