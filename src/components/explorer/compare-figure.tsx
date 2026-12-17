'use client';

import { useTranslations } from 'next-intl';
import { lazy } from 'react';

import type { FormatDataset } from '@/core/format';

import { useChangeText, type Tone } from '../charts/change';
import { ChartFigure } from '../charts/chart-figure';
import { CompareTiles, Dumbbells, type Compare } from '../charts/comparison';

const CompareTable = lazy(() =>
  import('../charts/tables').then((m) => ({ default: m.CompareTable })),
);

/** A comparison: two tiles, or a row per group when it is grouped. */
export function CompareFigure({
  view,
  title,
  dataset,
  tone,
}: {
  view: Compare;
  title: string;
  dataset: FormatDataset;
  tone: Tone;
}) {
  const t = useTranslations('Charts.caption');
  const changeText = useChangeText(view.unit, dataset);
  if (view.items === null) return <CompareTiles view={view} dataset={dataset} tone={tone} />;

  const size = (item: (typeof items)[number]) => Math.abs(item.change?.absolute ?? 0);
  const { items } = view;
  const most = items.reduce<(typeof items)[number] | undefined>(
    (a, b) => (a && size(a) >= size(b) ? a : b),
    undefined,
  );
  const isKnown = items.every((item) => item.change !== null);
  return (
    <ChartFigure
      title={title}
      caption={
        most?.change && most.change.absolute !== 0
          ? t('compare', { label: most.label, change: changeText(most.change) })
          : isKnown
            ? t('compareSame')
            : t('compareUnknown')
      }
      chart={<Dumbbells view={view} dataset={dataset} />}
      table={<CompareTable view={view} caption={title} dataset={dataset} />}
    />
  );
}
