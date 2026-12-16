import { addDays } from './dates.ts';
import type { DateRange } from './period.ts';

/**
 * Formatting (plan 4.8, 7.13): the interface language with the dataset's region. Where CLDR has no
 * data for a pair, Intl falls back to the language itself. Output keeps Intl's non-breaking and
 * thin spaces. Pure: it runs in the browser and on the server.
 */

export type Locale = 'en' | 'es';

export type FormatDataset = { id: 'us' | 'co'; currency: 'USD' | 'COP' };

/** The Intl locale for this dataset and interface language (plan 6.1, 7.13). */
export function intlLocale(locale: Locale, dataset: Pick<FormatDataset, 'id'>): string {
  if (locale === 'en') return 'en-US';
  return dataset.id === 'co' ? 'es-CO' : 'es-US';
}

// Money.

/**
 * Where "$" would read as another currency (COP in English), the symbol names it, "COP 20,000",
 * since amounts always show their currency (plan 4.8).
 */
function currency(
  locale: Locale,
  dataset: FormatDataset,
  options: Intl.NumberFormatOptions,
): Intl.NumberFormat {
  const intl = intlLocale(locale, dataset);
  const own = intl === 'es-CO' ? 'COP' : 'USD';
  return new Intl.NumberFormat(intl, {
    style: 'currency',
    currency: dataset.currency,
    currencyDisplay: dataset.currency === own ? 'narrowSymbol' : 'symbol',
    ...options,
  });
}

const digits = (count: number) => ({
  minimumFractionDigits: count,
  maximumFractionDigits: count,
});

/**
 * An amount from a filter, in major units, with every decimal it holds: "$25", "$25.50". Results
 * use formatMoney.
 */
export function formatAmount(amount: number, locale: Locale, dataset: FormatDataset): string {
  const decimals =
    amount
      .toFixed(6)
      .replace(/\.?0+$/, '')
      .split('.')[1]?.length ?? 0;
  const shown = decimals === 0 ? 0 : dataset.currency === 'USD' ? Math.max(2, decimals) : decimals;
  return currency(locale, dataset, digits(shown)).format(amount);
}

type MoneyOptions = {
  /** A "+" on gains as well as a "-" on losses, and neither on zero. */
  signed?: boolean;
};

/** An exact result, from minor units: dollars with cents, pesos without. */
export function formatMoney(
  minor: number,
  locale: Locale,
  dataset: FormatDataset,
  { signed = false }: MoneyOptions = {},
): string {
  return currency(locale, dataset, {
    ...digits(dataset.currency === 'COP' ? 0 : 2),
    signDisplay: signed ? 'exceptZero' : 'negative',
  }).format(minor / 100);
}

/**
 * A result rounded for prose: whole dollars, or thousands of pesos once it reaches 1,000. Halves
 * round away from zero, as Intl's do, so a fall reads the same as an equal rise.
 */
export function formatRoundedMoney(
  minor: number,
  locale: Locale,
  dataset: FormatDataset,
  { signed = false }: MoneyOptions = {},
): string {
  const major = minor / 100;
  const step = dataset.currency === 'COP' && Math.abs(major) >= 1000 ? 1000 : 1;
  return currency(locale, dataset, {
    ...digits(0),
    signDisplay: signed ? 'exceptZero' : 'negative',
  }).format(Math.sign(major) * Math.round(Math.abs(major) / step) * step);
}

/**
 * A short amount for chart axes: "$1.2K", "$1,2 M". CLDR's es-CO mixes "1 K" and "12 k", which
 * would show on one axis, so the K is always a capital.
 */
export function formatCompactMoney(minor: number, locale: Locale, dataset: FormatDataset): string {
  return currency(locale, dataset, {
    notation: 'compact',
    minimumFractionDigits: 0,
    maximumFractionDigits: 1,
  })
    .format(minor / 100)
    .replace(/k$/, 'K');
}

// Counts and percentages.

export function formatCount(
  count: number,
  locale: Locale,
  dataset: FormatDataset,
  { signed = false }: MoneyOptions = {},
): string {
  return new Intl.NumberFormat(intlLocale(locale, dataset), {
    signDisplay: signed ? 'exceptZero' : 'negative',
  }).format(count);
}

/** A ratio as a percentage with at most `decimals` decimals: 0.1234 is "12.3%". */
export function formatPercent(
  ratio: number,
  locale: Locale,
  dataset: FormatDataset,
  { signed = false, decimals = 1 }: MoneyOptions & { decimals?: number } = {},
): string {
  return new Intl.NumberFormat(intlLocale(locale, dataset), {
    style: 'percent',
    maximumFractionDigits: decimals,
    signDisplay: signed ? 'exceptZero' : 'negative',
  }).format(ratio);
}

// Dates. A YYYY-MM-DD is already local to the dataset, so it is formatted as that calendar day.

const utc = (date: string) => new Date(`${date}T00:00:00Z`);

function dates(
  locale: Locale,
  dataset: Pick<FormatDataset, 'id'>,
  options: Intl.DateTimeFormatOptions,
): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat(intlLocale(locale, dataset), { timeZone: 'UTC', ...options });
}

/** "August 1, 2026", or "August 1" without its year. */
export function formatLongDate(
  date: string,
  locale: Locale,
  dataset: Pick<FormatDataset, 'id'>,
  { year = true } = {},
): string {
  return dates(locale, dataset, {
    day: 'numeric',
    month: 'long',
    ...(year ? { year: 'numeric' } : {}),
  }).format(utc(date));
}

// Spelled out because dateStyle "medium" is all digits in es-CO ("1/08/2026"), unlike every other
// label, and can be read as January 8.
const SHORT_DATE = { day: 'numeric', month: 'short', year: 'numeric' } as const;

/** "Aug 1, 2026" */
export function formatShortDate(
  date: string,
  locale: Locale,
  dataset: Pick<FormatDataset, 'id'>,
): string {
  return dates(locale, dataset, SHORT_DATE).format(utc(date));
}

/** "Aug 1 – 31, 2026". One date when both ends are the same day. */
export function formatDateRange(
  { from, to }: DateRange,
  locale: Locale,
  dataset: Pick<FormatDataset, 'id'>,
): string {
  return dates(locale, dataset, SHORT_DATE).formatRange(utc(from), utc(to));
}

/**
 * The label of a trend's bucket: "Dec 5", "Dec 6 – 12" or "December". With the year when the whole
 * range crosses one (plan 4.8), months shortened to fit it.
 */
export function formatBucket(
  start: string,
  bucket: 'day' | 'week' | 'month',
  range: DateRange,
  locale: Locale,
  dataset: Pick<FormatDataset, 'id'>,
): string {
  const crosses = range.from.slice(0, 4) !== range.to.slice(0, 4);
  const year = crosses ? ({ year: 'numeric' } as const) : {};
  if (bucket === 'month') {
    return dates(locale, dataset, { month: crosses ? 'short' : 'long', ...year }).format(
      utc(start),
    );
  }
  const day = dates(locale, dataset, { day: 'numeric', month: 'short', ...year });
  return bucket === 'day'
    ? day.format(utc(start))
    : day.formatRange(utc(start), utc(addDays(start, 6)));
}
