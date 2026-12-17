/**
 * The fixed values and limits of a QuerySpec, apart from the schema in spec.ts. Components in the browser
 * import them from here, because spec.ts brings Zod, which is 32 KB (ADR 0007).
 */

export const KINDS = ['purchase', 'refund', 'income', 'transfer', 'fee', 'interest'] as const;
export const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export const PERIOD_UNITS = ['day', 'week', 'month', 'quarter', 'year'] as const;
export const METRICS = ['sum', 'count', 'avg', 'max'] as const;

export const LIMITS = {
  offset: { min: -24, max: 0 },
  span: { min: 1, max: 24 },
  lastNDays: { min: 1, max: 548 },
  listLimit: { min: 1, max: 100 },
  groupLimit: { min: 1, max: 20 },
  text: { min: 1, max: 40 },
  /** Ids per include or exclude list; the explorer never needs more. */
  ids: 50,
} as const;
