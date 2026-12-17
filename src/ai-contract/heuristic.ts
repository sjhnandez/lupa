import { foldForSearch } from '../core/search-text.ts';
import { LIMITS } from '../core/spec-values.ts';
import type { Filters, Period, QuerySpec, View } from '../core/spec.ts';

import type { CatalogContext } from './types.ts';

/**
 * The fake's guess at a question (plan 7.10): categories by name, the common periods, "by category" and
 * "top N", by the interpretation rules. It knows no merchants and no amounts, and it isn't meant to: it
 * only makes the app usable without the AI. Null when it recognizes nothing.
 */

const thisUnit = (unit: 'week' | 'month' | 'year'): Period => ({
  type: 'relative',
  unit,
  offset: 0,
  toDate: true,
});
const lastUnit = (unit: 'month' | 'year'): Period => ({ type: 'relative', unit, offset: -1 });

/** As foldForSearch leaves them: lowercase, without accents or punctuation. */
const PERIODS: [RegExp, (n: number) => Period][] = [
  [/ (?:this month|este mes) /, () => thisUnit('month')],
  [/ (?:last month|mes pasado) /, () => lastUnit('month')],
  [/ (?:this week|esta semana) /, () => thisUnit('week')],
  [/ (?:this year|este ano) /, () => thisUnit('year')],
  [/ (?:last year|ano pasado) /, () => lastUnit('year')],
  [/ (?:last|past|ultimos) (\d{1,3}) (?:days|dias) /, (n) => ({ type: 'last_n_days', n })],
  [
    / (?:last|past|ultimos) (\d{1,2}) (?:months|meses) /,
    (n) => ({ type: 'relative', unit: 'month', offset: 1 - n, span: n, toDate: true }),
  ],
];

function findPeriod(text: string): Period | undefined {
  for (const [pattern, period] of PERIODS) {
    const match = pattern.exec(text);
    if (!match) continue;
    const n = Number(match[1] ?? 1);
    const found = period(n);
    const { max: most } = found.type === 'last_n_days' ? LIMITS.lastNDays : LIMITS.span;
    if (n >= 1 && n <= most) return found;
  }
  return undefined;
}

/** "Compras" and "ingresos" are words of their own in the rules, and transfers need a filter more. */
const NOT_BY_NAME = new Set(['shopping', 'income', 'transfers']);

function findCategories(text: string, { categories }: CatalogContext): string[] {
  const found = categories.filter(
    ({ id, parentId, en, es }) =>
      !NOT_BY_NAME.has(id) &&
      !NOT_BY_NAME.has(parentId ?? '') &&
      [en, es].some((name) => text.includes(` ${foldForSearch(name)} `)),
  );
  // A parent already includes its children.
  const ids = new Set(found.map((category) => category.id));
  return found.filter(({ parentId }) => !ids.has(parentId ?? '')).map(({ id }) => id);
}

export function guess(question: string, context: CatalogContext): QuerySpec | null {
  const text = ` ${foldForSearch(question)} `;
  const period = findPeriod(text);
  const categories = findCategories(text, context);
  const byCategory = / (?:by category|por categoria) /.test(text);
  const top = / (?:top|los|las) (\d{1,3}) /.exec(text)?.[1];
  const biggest = / (?:top|biggest|largest|mas grandes) /.test(text);
  if (!period && categories.length === 0 && !byCategory && !biggest) return null;

  const spending = / (?:spen[dt]|spending|paid|gast\p{L}*|pagado) /u.test(text);
  const filters: Filters = {
    ...(period ? { period } : {}),
    ...(categories.length > 0 ? { categories: { include: categories } } : {}),
    ...(spending ? { direction: 'out' } : {}),
    ...(/ (?:purchases|compras) /.test(text) ? { kinds: ['purchase'] } : {}),
  };

  const limit = Math.min(Math.max(Number(top ?? 10), 1), LIMITS.listLimit.max);
  const [only] = categories;
  const isParent = context.categories.some(({ id, parentId }) => id === only && parentId === null);
  let view: View = { kind: 'list' };
  if (byCategory) {
    view = {
      kind: 'breakdown',
      metric: 'sum',
      by: categories.length === 1 && isParent ? 'category' : 'parent_category',
    };
  } else if (biggest) {
    view = { kind: 'list', sort: { by: 'amount', dir: 'desc' }, limit };
  } else if (/ (?:how many|cuant[oa]s) /.test(text)) {
    view = { kind: 'total', metric: 'count' };
  } else if (/ (?:average|promedio) /.test(text)) {
    view = { kind: 'total', metric: 'avg' };
  } else if (spending || / (?:how much|cuanto) /.test(text)) {
    view = { kind: 'total', metric: 'sum' };
  }
  return { v: 1, filters, view };
}
