import { formatCount, formatMoney, type FormatDataset, type Locale } from '@/core/format';
import { PAGE_SIZE } from '@/core/query';
import type { Unit, ViewResult } from '@/core/result';

/** A view's value as text: money or a number of transactions, and a dash when there is none. */
export function formatMeasure(
  value: number | null,
  unit: Unit,
  locale: Locale,
  dataset: FormatDataset,
): string {
  if (value === null) return '–';
  return unit === 'money'
    ? formatMoney(value, locale, dataset)
    : formatCount(value, locale, dataset);
}

/** The parts of "51–60, page 2 of 2" (Explorer.list.range). */
export function pageRange(
  { page, pages, rows }: Extract<ViewResult, { kind: 'list' }>,
  locale: Locale,
  dataset: FormatDataset,
) {
  const count = (value: number) => formatCount(value, locale, dataset);
  return {
    from: count(page * PAGE_SIZE + 1),
    to: count(page * PAGE_SIZE + rows.length),
    page: count(page + 1),
    pages: count(pages),
  };
}
