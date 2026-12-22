import { canonicalJson } from './encode.ts';
import type { QuerySpec } from './spec.ts';

/**
 * The parts of a spec that have a control, or a name in the interface (plan 4.5). What a filter leaves out
 * is shown apart from what it includes, so it is marked apart.
 */
export const MARKABLE = [
  'period',
  'categories',
  'categoriesExcept',
  'merchants',
  'merchantsExcept',
  'accounts',
  'amount',
  'direction',
  'kinds',
  'weekdays',
  'text',
  'includeTransfers',
  'view',
  'metric',
  'sort',
  'limit',
  'by',
  'bucket',
  'with',
] as const;
export type Markable = (typeof MARKABLE)[number];

/** What each control holds. A part that the spec doesn't have is undefined. */
function partsOf({ filters, view }: QuerySpec): Partial<Record<Markable, unknown>> {
  const { categories, merchants, ...others } = filters;
  const { kind, ...controls } = view;
  return {
    ...others,
    categories: categories?.include,
    categoriesExcept: categories?.exclude,
    merchants: merchants?.include,
    merchantsExcept: merchants?.exclude,
    view: kind,
    ...controls,
  };
}

/**
 * The controls to mark as "Set from your question": those that still hold what the AI's query gave them.
 * Editing one clears its mark, and going back to the AI's view brings it back.
 */
export function aiMarks(fromAi: QuerySpec | null, shown: QuerySpec): ReadonlySet<Markable> {
  if (fromAi === null) return new Set();
  const set = partsOf(fromAi);
  const now = partsOf(shown);
  const same = (part: Markable) =>
    set[part] !== undefined &&
    now[part] !== undefined &&
    canonicalJson(set[part]) === canonicalJson(now[part]);
  // Another kind of view has controls of its own, even where they share a name.
  const sameView = same('view');
  const ofView: readonly Markable[] = ['metric', 'sort', 'limit', 'by', 'bucket', 'with'];
  return new Set(MARKABLE.filter((part) => same(part) && (sameView || !ofView.includes(part))));
}
