import { useLocale, useTranslations } from 'next-intl';

import { DATASETS } from '@/data/catalog/datasets';
import type { DatasetId } from '@/data/catalog/types';
import { passEvery, type Score } from '@/server/eval-report';

import { useNumbers } from '../numbers';

/** How the /evals page writes its numbers and names. */
export function useFigures() {
  const t = useTranslations('Evals');
  const locale = useLocale();
  const numbers = useNumbers();

  return {
    ...numbers,
    /** pass^k: the share of cases that were right every time. */
    every: (score: Score | null | undefined) => numbers.percent(score && passEvery(score)),
    data: (id: DatasetId) => DATASETS[id][locale === 'es' ? 'labelEs' : 'labelEn'],
    /** The fake answers for no model in particular. */
    model: (name: string) => (name === 'fake' ? t('fake') : name),
  };
}
