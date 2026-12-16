'use client';

import { useTranslations } from 'next-intl';
import { useId } from 'react';

import type { Period } from '@/core/spec';

import { PERIOD_PRESETS, PRESET_NAMES, presetOf, type PeriodPreset } from './period-presets';

const OTHER = 'other';

/** The period, as a list of presets. M2.3 replaces it with the date range control (plan 4.5). */
export function PeriodSelect({
  period,
  label,
  onChange,
}: {
  period: Period | undefined;
  /** How the current period reads, for one that isn't a preset. */
  label: string;
  onChange: (period: Period) => void;
}) {
  // i18n-keys: Explorer.period.thisMonth, Explorer.period.lastMonth, Explorer.period.last30Days
  // i18n-keys: Explorer.period.last90Days, Explorer.period.thisYear, Explorer.period.last12Months
  const t = useTranslations('Explorer.period');
  const id = useId();
  const preset = presetOf(period);

  return (
    <div className="flex flex-col items-start gap-1">
      <label htmlFor={id} className="text-sm font-medium">
        {t('label')}
      </label>
      <select
        id={id}
        value={preset ?? OTHER}
        onChange={(event) => {
          const chosen = event.target.value;
          if (chosen !== OTHER) onChange(PERIOD_PRESETS[chosen as PeriodPreset]);
        }}
        className="min-h-10 rounded-md border border-control bg-card px-3 text-ink"
      >
        {preset === null && <option value={OTHER}>{label}</option>}
        {PRESET_NAMES.map((name) => (
          <option key={name} value={name}>
            {t(name)}
          </option>
        ))}
      </select>
    </div>
  );
}
