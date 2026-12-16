import { useLocale, useTranslations } from 'next-intl';

import { formatPercent, type FormatDataset } from '@/core/format';
import type { ViewResult } from '@/core/result';

import { formatMeasure } from './measure';

type Breakdown = Extract<ViewResult, { kind: 'breakdown' }>;

/** A breakdown as a table. M2.4 draws the bars and keeps this as their text version (plan 7.12). */
export function BreakdownTable({
  view,
  caption,
  dataset,
}: {
  view: Breakdown;
  caption: string;
  dataset: FormatDataset;
}) {
  const t = useTranslations('Explorer.breakdown');
  const locale = useLocale();
  const rows = [
    ...view.items,
    ...(view.other
      ? [
          {
            ...view.other,
            key: 'other',
            label: t('other', { label: view.other.label, groups: view.other.groups }),
          },
        ]
      : []),
  ];
  // Averages and maxima aren't parts of a whole, so they have no shares.
  const hasShares = rows.some((row) => row.share !== null);

  return (
    <table className="mt-6 w-full max-w-xl text-start">
      <caption className="sr-only">{caption}</caption>
      <thead className="text-sm text-ink-secondary">
        <tr className="border-b border-control">
          <th scope="col" className="py-2 pe-4 text-start font-medium">
            {t('group')}
          </th>
          <th scope="col" className="py-2 text-end font-medium">
            {view.unit === 'money' ? t('amount') : t('count')}
          </th>
          {hasShares && (
            <th scope="col" className="py-2 ps-4 text-end font-medium">
              {t('share')}
            </th>
          )}
        </tr>
      </thead>
      <tbody className="tabular-nums">
        {rows.map((row) => (
          <tr key={row.key} className="border-b border-hairline">
            <th scope="row" className="py-2 pe-4 text-start font-normal">
              {row.label}
            </th>
            <td className="py-2 text-end">
              {formatMeasure(row.value, view.unit, locale, dataset)}
            </td>
            {hasShares && (
              <td className="py-2 ps-4 text-end text-ink-secondary">
                {row.share === null ? '–' : formatPercent(row.share, locale, dataset)}
              </td>
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
