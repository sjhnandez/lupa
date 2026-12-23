import { useLocale, useTranslations } from 'next-intl';

import { formatLongDate, formatPercent, intlLocale } from '@/core/format';
import { DATASETS, DEFAULT_DATASET } from '@/data/catalog/datasets';
import type { DatasetId } from '@/data/catalog/types';
import { passEvery, type Score } from '@/server/eval-report';

/** How the /evals page writes its numbers. They belong to no dataset, so the language's own decides. */
export function useFigures() {
  const t = useTranslations('Evals');
  const how = useTranslations('Ask.how');
  const locale = useLocale();
  const dataset = DATASETS[DEFAULT_DATASET[locale]];
  const number = (value: number, options?: Intl.NumberFormatOptions) =>
    new Intl.NumberFormat(intlLocale(locale, dataset), options).format(value);
  const percent = (share: number | null | undefined) =>
    share == null ? '–' : formatPercent(share, locale, dataset);

  return {
    percent,
    /** pass^k: the share of cases that were right every time. */
    every: (score: Score | null | undefined) => percent(score && passEvery(score)),
    seconds: (ms: number) =>
      how('seconds', { seconds: number(ms / 1000, { maximumFractionDigits: 1 }) }),
    usd: (amount: number, maximumFractionDigits = 4) =>
      number(amount, { style: 'currency', currency: 'USD', maximumFractionDigits }),
    /** The day of a moment, in UTC as the report has it. */
    day: (moment: string) => formatLongDate(moment.slice(0, 10), locale, dataset),
    data: (id: DatasetId) => DATASETS[id][locale === 'es' ? 'labelEs' : 'labelEn'],
    /** The fake answers for no model in particular. */
    model: (name: string) => (name === 'fake' ? t('fake') : name),
  };
}
