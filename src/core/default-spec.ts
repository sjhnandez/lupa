import type { Period, QuerySpec } from './spec.ts';

/**
 * This month, where no period was asked for and one is needed. Data runs through yesterday, so on the 1st
 * this month has none yet, and it is last month instead.
 */
export function currentMonth(today: string): Period {
  return today.endsWith('-01')
    ? { type: 'relative', unit: 'month', offset: -1 }
    : { type: 'relative', unit: 'month', offset: 0, toDate: true };
}

/** What the explorer opens on (plan 4.2): spending this month, by category. */
export function defaultSpec(today: string): QuerySpec {
  return {
    v: 1,
    filters: {
      period: currentMonth(today),
      direction: 'out',
    },
    view: { kind: 'breakdown', metric: 'sum', by: 'parent_category' },
  };
}
