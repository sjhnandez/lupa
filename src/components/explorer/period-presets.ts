import { canonicalJson } from '@/core/encode';
import type { Period } from '@/core/spec';

/** The periods offered first (plan 4.5), as the interpretation rules define them. */
export const PERIOD_PRESETS = {
  thisMonth: { type: 'relative', unit: 'month', offset: 0, toDate: true },
  lastMonth: { type: 'relative', unit: 'month', offset: -1 },
  last30Days: { type: 'last_n_days', n: 30 },
  last90Days: { type: 'last_n_days', n: 90 },
  thisYear: { type: 'relative', unit: 'year', offset: 0, toDate: true },
  last12Months: { type: 'relative', unit: 'month', offset: -11, span: 12, toDate: true },
} as const satisfies Record<string, Period>;

export type PeriodPreset = keyof typeof PERIOD_PRESETS;

export const PRESET_NAMES = Object.keys(PERIOD_PRESETS) as PeriodPreset[];

/** The preset that is this period, if one is. */
export function presetOf(period: Period | undefined): PeriodPreset | null {
  const json = canonicalJson(period);
  return PRESET_NAMES.find((name) => canonicalJson(PERIOD_PRESETS[name]) === json) ?? null;
}
