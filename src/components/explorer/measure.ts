import { formatCount, formatMoney, type FormatDataset, type Locale } from '@/core/format';
import type { Unit } from '@/core/result';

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
