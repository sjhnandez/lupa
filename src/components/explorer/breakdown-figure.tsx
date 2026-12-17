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
  const first = view.items.reduce((a, b) => ((b.value ?? 0) > (a.value ?? 0) ? b : a));
  const value = formatMeasure(first.value, view.unit, locale, dataset);
  const caption =
    first.share === null
      ? t('breakdown', { label: first.label, value })
      : t('breakdownShare', {
          label: first.label,
          value,
          share: formatPercent(first.share, locale, dataset),
        });
  return (
    <ChartFigure
      title={title}
      caption={caption}
      chart={<BreakdownBars view={view} dataset={dataset} />}
      table={<BreakdownTable view={view} caption={title} dataset={dataset} />}
    />
  );
}
