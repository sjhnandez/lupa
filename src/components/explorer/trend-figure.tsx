'use client';

import { useLocale, useTranslations } from 'next-intl';
import { lazy } from 'react';

import type { FormatDataset } from '@/core/format';

import { ChartFigure } from '../charts/chart-figure';
import { Trend, type TrendView } from '../charts/trend';

import { formatMeasure } from './measure';

const TrendTable = lazy(() => import('../charts/tables').then((m) => ({ default: m.TrendTable })));

export function TrendFigure({
  view,
  title,
  dataset,
}: {
  view: TrendView;
  title: string;
  dataset: FormatDataset;
}) {
  const t = useTranslations('Charts.caption');
  const locale = useLocale();
  const highest = view.buckets.reduce((a, b) => ((b.value ?? 0) > (a.value ?? 0) ? b : a));
  return (
    <ChartFigure
      title={title}
      caption={t('highest', {
        label: highest.label,
        value: formatMeasure(highest.value, view.unit, locale, dataset),
      })}
      chart={<Trend key={view.bucket} view={view} dataset={dataset} />}
      table={<TrendTable view={view} caption={title} dataset={dataset} />}
    />
  );
}
