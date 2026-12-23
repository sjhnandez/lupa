'use client';

import { useLocale, useTranslations } from 'next-intl';

import { formatCount, formatPercent, type FormatDataset } from '@/core/format';

import { formatMeasure } from '../explorer/measure';

import { useBreakdownRows, type Breakdown } from './breakdown-bars';
import { useChangeText } from './change';
import { useCompareRows, type Compare } from './comparison';
import { DataTable } from './data-table';
import type { TrendView } from './trend';

/** The charts as tables: every value, without a pointer or a picture (plan 7.12). */

/** A long one scrolls, so that it takes no more room than the chart did. */
const TALLEST = 'max-h-120';

type Props<View> = { view: View; caption: string; dataset: FormatDataset };

export function BreakdownTable({ view, caption, dataset }: Props<Breakdown>) {
  const t = useTranslations('Charts.table');
  const locale = useLocale();
  const rows = useBreakdownRows(view);
  const isMoney = view.unit === 'money';
  // Averages and maxima aren't parts of a whole, so they have no shares.
  const hasShares = rows.some((row) => row.share !== null);
  return (
    <DataTable
      className={TALLEST}
      caption={caption}
      columns={[
        t('group'),
        ...(isMoney ? [t('amount')] : []),
        t('transactions'),
        ...(hasShares ? [t('share')] : []),
      ]}
      rows={rows.map((row) => ({
        key: row.key,
        cells: [
          row.label,
          ...(isMoney ? [formatMeasure(row.value, view.unit, locale, dataset)] : []),
          formatCount(row.count, locale, dataset),
          ...(hasShares
            ? [row.share === null ? '–' : formatPercent(row.share, locale, dataset)]
            : []),
        ],
      }))}
    />
  );
}

export function TrendTable({ view, caption, dataset }: Props<TrendView>) {
  // i18n-keys: Charts.table.day, Charts.table.week, Charts.table.month
  const t = useTranslations('Charts');
  const locale = useLocale();
  const isMoney = view.unit === 'money';
  const format = (value: number | null) => formatMeasure(value, view.unit, locale, dataset);
  return (
    <DataTable
      className={TALLEST}
      caption={caption}
      columns={[
        t(`table.${view.bucket}`),
        ...(isMoney ? [t('table.amount')] : []),
        t('table.transactions'),
      ]}
      rows={[
        ...view.buckets.map((bucket) => ({
          key: bucket.start,
          cells: [
            bucket.partial ? `${bucket.label} (${t('partial')})` : bucket.label,
            ...(isMoney ? [format(bucket.value)] : []),
            formatCount(bucket.count, locale, dataset),
          ],
        })),
        ...(view.average === null
          ? []
          : [
              {
                key: 'average',
                cells: [t('table.average'), format(view.average), ...(isMoney ? [''] : [])],
              },
            ]),
      ]}
    />
  );
}

export function CompareTable({ view, caption, dataset }: Props<Compare>) {
  const t = useTranslations('Charts');
  const locale = useLocale();
  const rows = useCompareRows(view);
  const changeText = useChangeText(view.unit, dataset);
  const format = (value: number | null) => formatMeasure(value, view.unit, locale, dataset);
  return (
    <DataTable
      className={TALLEST}
      caption={caption}
      columns={[
        t('table.group'),
        view.currentDays?.label ?? t('table.current'),
        view.previousDays?.label ?? t('table.previous'),
        t('table.change'),
      ]}
      rows={rows.map((row) => ({
        key: row.key,
        cells: [
          row.label,
          format(row.current.value),
          format(row.previous.value),
          row.change ? changeText(row.change) : '–',
        ],
      }))}
    />
  );
}
