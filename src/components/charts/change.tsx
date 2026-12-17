import { useLocale, useTranslations } from 'next-intl';

import { formatPercent, type FormatDataset, type Locale } from '@/core/format';
import type { Change, Stats, Unit } from '@/core/result';

import { formatMeasure } from '../explorer/measure';

/** Whether more is bad news (money out), good news (money in), or neither. */
export type Tone = 'out' | 'in' | 'neutral';

/** Money that only leaves, or only arrives. With both, more of it is neither good nor bad. */
export function toneOf(stats: Pick<Stats, 'outMinor' | 'inMinor'>): Tone {
  if (stats.inMinor === 0 && stats.outMinor > 0) return 'out';
  if (stats.outMinor === 0 && stats.inMinor > 0) return 'in';
  return 'neutral';
}

/** "12%", or null where a percentage says nothing: there was nothing before, or it rounds to zero. */
export function changePercent(
  { relative }: Change,
  locale: Locale,
  dataset: FormatDataset,
): string | null {
  const size = Math.abs(relative ?? 0);
  return size < 0.005 ? null : formatPercent(size, locale, dataset, { decimals: 0 });
}

/** "$184.56 more (12%)". */
export function useChangeText(unit: Unit, dataset: FormatDataset) {
  const t = useTranslations('Charts.change');
  const locale = useLocale();
  return (change: Change): string => {
    const { absolute } = change;
    if (absolute === 0) return t('same');
    const amount = formatMeasure(Math.abs(absolute), unit, locale, dataset);
    const percent = changePercent(change, locale, dataset);
    const more = absolute > 0;
    if (percent === null) return more ? t('more', { amount }) : t('less', { amount });
    return more ? t('morePercent', { amount, percent }) : t('lessPercent', { amount, percent });
  };
}

/** The arrow of a change. It carries the colour, which never stands alone: the words are beside it. */
export function ChangeArrow({ change, tone }: { change: Change; tone: Tone }) {
  if (change.absolute === 0) return null;
  const up = change.absolute > 0;
  const color =
    tone === 'neutral'
      ? 'text-ink-secondary'
      : up === (tone === 'out')
        ? 'text-worse'
        : 'text-better';
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 12 12"
      className={`inline size-3 shrink-0 ${color} forced-colors:text-[CanvasText]`}
      fill="none"
    >
      <path
        d={up ? 'M6 10.5v-9M2 5.5l4-4 4 4' : 'M6 1.5v9M2 6.5l4 4 4-4'}
        stroke="currentColor"
        strokeWidth="2"
      />
    </svg>
  );
}
