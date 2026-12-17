'use client';

import { useLocale, useTranslations } from 'next-intl';

import { formatCount, formatPercent, type FormatDataset } from '@/core/format';

import { formatMeasure } from '../explorer/measure';

import { useBreakdownRows, type Breakdown } from './breakdown-bars';
import { useChangeText } from './change';
import { useCompareRows, type Compare } from './comparison';
import type { TrendView } from './trend';

/** The charts as tables: every value, without a pointer or a picture (plan 7.12). */

type Row = { key: string; cells: string[] };

function DataTable({
  caption,
  columns,
  rows,
}: {
  caption: string;
  columns: string[];
  rows: Row[];
}) {
  return (
    // Wide tables scroll inside their own box, which the keyboard can reach.
    // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
    <div className="max-h-120 overflow-auto" role="region" aria-label={caption} tabIndex={0}>
      <table className="w-full text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead className="text-ink-secondary">
          <tr className="border-b border-control">
            {columns.map((column, i) => (
              <th
                key={column}
                scope="col"
                className={`py-2 font-medium ${i === 0 ? 'pe-4 text-start' : 'ps-4 text-end'}`}
              >
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="tabular-nums">
          {rows.map(({ key, cells: [first, ...others] }) => (
            <tr key={key} className="border-b border-hairline">
              <th scope="row" className="py-2 pe-4 text-start font-normal">
                {first}
              </th>
              {others.map((cell, i) => (
                <td key={columns[i + 1]} className="py-2 ps-4 text-end whitespace-nowrap">
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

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
