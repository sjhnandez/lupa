'use client';

import { useLocale, useTranslations } from 'next-intl';
import { lazy } from 'react';

import { formatPercent, type FormatDataset } from '@/core/format';

import { BreakdownBars, type Breakdown } from '../charts/breakdown-bars';
import { ChartFigure } from '../charts/chart-figure';

import { formatMeasure } from './measure';

const BreakdownTable = lazy(() =>
  import('../charts/tables').then((m) => ({ default: m.BreakdownTable })),
);

/** The breakdown: the page's first view, so its bars load with it. */
export function BreakdownFigure({
  view,
  title,
  dataset,
}: {
  view: Breakdown;
  title: string;
  dataset: FormatDataset;
}) {
  const t = useTranslations('Charts.caption');
  const locale = useLocale();
  const { sort, items, other } = view;

  // Only what the order and the groups past the limit let it say.
  const [first] = items;
  const highest = items.reduce<typeof first>(
    (a, b) => (a && (a.value ?? 0) >= (b.value ?? 0) ? a : b),
    undefined,
  );
  const about = sort === 'label' ? highest : first;
  const value = formatMeasure(about?.value ?? null, view.unit, locale, dataset);
  const label = about?.label ?? '';
  const caption =
    sort === 'value_asc'
      ? t('lowest', { label, value })
      : sort === 'label'
        ? other
          ? t('highestShown', { label, value })
          : t('highest', { label, value })
        : about?.share == null
          ? t('first', { label, value })
          : t('firstShare', { label, value, share: formatPercent(about.share, locale, dataset) });
  return (
    <ChartFigure
      title={title}
      caption={caption}
      chart={<BreakdownBars view={view} dataset={dataset} />}
      table={<BreakdownTable view={view} caption={title} dataset={dataset} />}
    />
  );
}
