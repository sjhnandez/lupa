import { useLocale, useTranslations } from 'next-intl';

import { formatBucket, formatLongDate, formatPercent, intlLocale } from '@/core/format';
import type { DateRange } from '@/core/period';
import { DATASETS, DEFAULT_DATASET } from '@/data/catalog/datasets';

/** How /evals and /stats write their numbers. They belong to no dataset, so the language's own decides. */
export function useNumbers() {
  const how = useTranslations('Ask.how');
  const locale = useLocale();
  const dataset = DATASETS[DEFAULT_DATASET[locale]];
  const number = (value: number, options?: Intl.NumberFormatOptions) =>
    new Intl.NumberFormat(intlLocale(locale, dataset), options).format(value);

  return {
    count: (value: number) => number(value),
    percent: (share: number | null | undefined) =>
      share == null ? '–' : formatPercent(share, locale, dataset),
    seconds: (ms: number) =>
      how('seconds', { seconds: number(ms / 1000, { maximumFractionDigits: 1 }) }),
    usd: (amount: number, maximumFractionDigits = 4) =>
      number(amount, { style: 'currency', currency: 'USD', maximumFractionDigits }),
    /** The day of a moment, in UTC as the report has it. */
    day: (moment: string) => formatLongDate(moment.slice(0, 10), locale, dataset),
    /** "Nov 18", of "2026-11-18". With its year when the range crosses one. */
    shortDay: (day: string, range: DateRange) => formatBucket(day, 'day', range, locale, dataset),
    /** "November 2026", of "2026-11". */
    month: (month: string) =>
      new Intl.DateTimeFormat(intlLocale(locale, dataset), {
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC',
      }).format(new Date(`${month}-01T00:00:00Z`)),
  };
}
