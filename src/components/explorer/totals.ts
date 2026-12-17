import { useLocale, useTranslations } from 'next-intl';

import { formatCount, formatMoney, type FormatDataset } from '@/core/format';
import type { Change, Stats } from '@/core/result';
import type { QueryAnswer } from '@/server/answer-query';

import { changePercent, type Tone } from '../charts/change';

export type Total = {
  label: string;
  value: string;
  /** Against the period before, for a period relative to today. */
  change: { change: Change; tone: Tone; text: string } | null;
};

/**
 * The totals every view has: money in each direction and the number of transactions. A direction with
 * nothing in it is left out, since in a view of spending "Money in: $0" would look like a fact about
 * income. Empty when nothing matches.
 *
 * A comparison has its own two periods, so its totals don't add a third.
 */
export function useTotals(answer: QueryAnswer | undefined, dataset: FormatDataset): Total[] {
  const t = useTranslations('Explorer.summary');
  const locale = useLocale();
  const stats = answer?.result.stats;
  if (!stats || stats.days === null || stats.count === 0) return [];
  const previous = answer.result.view.kind === 'compare' ? null : stats.previous;

  const total = (
    key: keyof NonNullable<Stats['previous']>['change'],
    label: string,
    tone: Tone,
    format: (value: number) => string,
  ): Total => {
    const value = format(stats[key]);
    if (!previous) return { label, value, change: null };
    const change = previous.change[key];
    const period = previous.days.label;
    const size = changePercent(change, locale, dataset) ?? format(Math.abs(change.absolute));
    const text =
      change.absolute === 0
        ? t('same', { period })
        : change.absolute > 0
          ? t('more', { size, period })
          : t('less', { size, period });
    return { label, value, change: { change, tone, text } };
  };
  const money = (minor: number) => formatMoney(minor, locale, dataset);
  return [
    ...(stats.outMinor > 0 ? [total('outMinor', t('out'), 'out', money)] : []),
    ...(stats.inMinor > 0 ? [total('inMinor', t('in'), 'in', money)] : []),
    total('count', t('count'), 'neutral', (count) => formatCount(count, locale, dataset)),
  ];
}
