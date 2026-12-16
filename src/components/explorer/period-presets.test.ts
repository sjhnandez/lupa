import { describe, expect, it } from 'vitest';

import { resolvePeriod } from '@/core/period';
import { PeriodSchema } from '@/core/spec';
import { periodContext } from '@/data/catalog';

import { PERIOD_PRESETS, PRESET_NAMES, presetOf } from './period-presets';

describe('period presets', () => {
  it('are valid periods that cover the days their names say', () => {
    const ctx = periodContext('us', '2026-12-16');
    const days = PRESET_NAMES.map((name) => {
      const { from, to } = resolvePeriod(PeriodSchema.parse(PERIOD_PRESETS[name]), ctx);
      return [name, from, to];
    });
    expect(days).toEqual([
      ['thisMonth', '2026-12-01', '2026-12-16'],
      ['lastMonth', '2026-11-01', '2026-11-30'],
      ['last30Days', '2026-11-17', '2026-12-16'],
      ['last90Days', '2026-09-18', '2026-12-16'],
      ['thisYear', '2026-01-01', '2026-12-16'],
      ['last12Months', '2026-01-01', '2026-12-16'],
    ]);
  });

  it('are recognized whatever the order of their keys', () => {
    expect(presetOf({ toDate: true, offset: 0, unit: 'month', type: 'relative' })).toBe(
      'thisMonth',
    );
    for (const name of PRESET_NAMES) expect(presetOf(PERIOD_PRESETS[name])).toBe(name);
  });

  it('are not confused with other periods, or with none', () => {
    expect(presetOf({ type: 'relative', unit: 'month', offset: 0 })).toBeNull();
    expect(presetOf({ type: 'range', from: '2026-12-01' })).toBeNull();
    expect(presetOf(undefined)).toBeNull();
  });
});
