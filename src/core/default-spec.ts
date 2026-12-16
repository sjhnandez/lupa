import type { QuerySpec } from './spec.ts';

/**
 * What the explorer opens on (plan 4.2): spending this month, by category. Data runs through
 * yesterday, so on the 1st this month has none yet, and it opens on last month instead.
 */
export function defaultSpec(today: string): QuerySpec {
  return {
    v: 1,
    filters: {
      period: today.endsWith('-01')
        ? { type: 'relative', unit: 'month', offset: -1 }
        : { type: 'relative', unit: 'month', offset: 0, toDate: true },
      direction: 'out',
    },
    view: { kind: 'breakdown', metric: 'sum', by: 'parent_category' },
  };
}
