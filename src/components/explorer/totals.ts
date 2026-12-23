import { useLocale, useTranslations } from 'next-intl';

import { formatCount, formatMoney, type FormatDataset } from '@/core/format';
import type { Change, Stats } from '@/core/result';
import type { QueryAnswer } from '@/server/answer-query';

import { changePercent, type Tone } from '../charts/change';

import { formatMeasure, pageRange } from './measure';

/** Nothing to show. A comparison can have something on its other side only. */
export function isEmpty({ result: { stats, view } }: QueryAnswer): boolean {
  return (
    stats.count === 0 && !(view.kind === 'compare' && view.current.count + view.previous.count > 0)
  );
}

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

/**
 * What a screen reader hears of a new answer: what it is about, and the totals or a comparison's two
 * sides. Of a list with several pages, also which one it is on.
 */
export function useSpokenAnswer(answer: QueryAnswer | undefined, dataset: FormatDataset): string {
  const t = useTranslations('Explorer.summary');
  const list = useTranslations('Explorer.list');
  const locale = useLocale();
  const totals = useTotals(answer, dataset);
  if (!answer) return '';
  const { sentence } = answer.interpretation;
  if (isEmpty(answer)) return `${sentence} ${t('empty')}`;
  const { view } = answer.result;
  const parts =
    view.kind === 'compare'
      ? [
          { days: view.currentDays, side: view.current },
          { days: view.previousDays, side: view.previous },
        ].flatMap(({ days, side }) =>
          days
            ? [{ label: days.label, value: formatMeasure(side.value, view.unit, locale, dataset) }]
            : [],
        )
      : totals;
  const said = parts.map(({ label, value }) => `${label}: ${value}`);
  if (view.kind === 'list' && view.pages > 1)
    said.push(
      view.rows.length === 0 ? list('noSuchPage') : list('range', pageRange(view, locale, dataset)),
    );
  return `${sentence} ${said.join('. ')}`;
}
