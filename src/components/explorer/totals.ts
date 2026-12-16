import { useLocale, useTranslations } from 'next-intl';

import { formatCount, formatMoney, type FormatDataset } from '@/core/format';
import type { QueryAnswer } from '@/server/answer-query';

export type Total = { label: string; value: string };

/**
 * The totals every view has: money in each direction and the number of transactions. A direction with
 * nothing in it is left out, since in a view of spending "Money in: $0" would look like a fact about
 * income. Empty when nothing matches.
 */
export function useTotals(answer: QueryAnswer | undefined, dataset: FormatDataset): Total[] {
  const t = useTranslations('Explorer.summary');
  const locale = useLocale();
  const stats = answer?.result.stats;
  if (!stats || stats.days === null || stats.count === 0) return [];
  const money = (minor: number) => formatMoney(minor, locale, dataset);
  return [
    ...(stats.outMinor > 0 ? [{ label: t('out'), value: money(stats.outMinor) }] : []),
    ...(stats.inMinor > 0 ? [{ label: t('in'), value: money(stats.inMinor) }] : []),
    { label: t('count'), value: formatCount(stats.count, locale, dataset) },
  ];
}
