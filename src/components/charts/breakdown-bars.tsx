'use client';

import { useLocale, useTranslations } from 'next-intl';

import { formatPercent, type FormatDataset } from '@/core/format';
import type { ViewResult } from '@/core/result';

import { formatMeasure } from '../explorer/measure';

import { Tooltip } from './tooltip';
import { useMarks } from './use-marks';

export type Breakdown = Extract<ViewResult, { kind: 'breakdown' }>;

/** The groups of a breakdown, and the ones past the limit as one more. */
export function useBreakdownRows(view: Breakdown) {
  const t = useTranslations('Charts');
  const { items, other } = view;
  return [
    ...items.map((item) => ({ ...item, isOther: false })),
    ...(other
      ? [
          {
            ...other,
            key: 'other',
            label: t('other', { label: other.label, groups: other.groups }),
            isOther: true,
          },
        ]
      : []),
  ];
}

/**
 * Ranked horizontal bars in one colour, with the value at each tip and "Other" in gray. Plain HTML, so
 * that the first view works before any script. Each row reacts as a whole, not only its bar.
 */
export function BreakdownBars({ view, dataset }: { view: Breakdown; dataset: FormatDataset }) {
  const t = useTranslations('Charts');
  const locale = useLocale();
  const rows = useBreakdownRows(view);
  const { root, shown, mark, area } = useMarks(rows.length, 0);
  const largest = Math.max(...rows.map((row) => row.value ?? 0), 1);

  return (
    <div ref={root} role="group" aria-label={t('bars')}>
      {rows.map((row, index) => {
        const value = formatMeasure(row.value, view.unit, locale, dataset);
        const transactions = t('transactions', { count: row.count });
        return (
          // The bar's name says all of this, so the parts are hidden from screen readers.
          <div key={row.key} {...area(index)} className="relative">
            <div
              role="img"
              aria-label={
                view.unit === 'count'
                  ? t('markCount', { label: row.label, transactions })
                  : t('mark', { label: row.label, value, transactions })
              }
              {...mark(index)}
              className="grid gap-x-3 rounded-md py-1.5 hover:bg-page sm:grid-cols-[11rem_1fr] sm:items-center"
            >
              <span className="text-sm wrap-anywhere">{row.label}</span>
              <span className="flex min-h-5 items-center gap-2">
                <span
                  className={`h-5 min-w-0.5 rounded-e-[4px] ${
                    // Hollow where there is no gray to set it apart.
                    row.isOther ? 'border-ink bg-muted forced-colors:border-2' : 'bg-accent'
                  }`}
                  style={{ width: `calc((100% - 8rem) * ${(row.value ?? 0) / largest})` }}
                />
                <span className="text-sm whitespace-nowrap tabular-nums">{value}</span>
              </span>
            </div>
            {shown === index && (
              <Tooltip
                value={value}
                label={row.label}
                details={[
                  ...(view.unit === 'count' ? [] : [transactions]),
                  ...(row.share === null
                    ? []
                    : [t('share', { share: formatPercent(row.share, locale, dataset) })]),
                ]}
                className="absolute end-0 top-full z-10"
              />
            )}
          </div>
        );
      })}
    </div>
  );
}
