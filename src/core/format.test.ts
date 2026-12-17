import { describe, expect, it } from 'vitest';

import {
  formatAmount,
  formatBucket,
  formatCompactMoney,
  formatCount,
  formatDateRange,
  formatLongDate,
  formatMoney,
  formatPercent,
  formatRoundedMoney,
  formatShortDate,
  intlLocale,
  type FormatDataset,
  type Locale,
} from './format';

const us: FormatDataset = { id: 'us', currency: 'USD' };
const co: FormatDataset = { id: 'co', currency: 'COP' };
/** The four combinations of language and dataset. */
const ALL: [string, Locale, FormatDataset][] = [
  ['en, USD', 'en', us],
  ['es, USD', 'es', us],
  ['en, COP', 'en', co],
  ['es, COP', 'es', co],
];
/** Intl's non-breaking and thin spaces, made visible. */
const visible = (text: string) => text.replace(/ /g, '⍽').replace(/ /g, '·');

describe('intlLocale (plan 6.1)', () => {
  it('is the language with the dataset’s region', () => {
    expect(ALL.map(([, locale, dataset]) => intlLocale(locale, dataset))).toEqual([
      'en-US',
      'es-US',
      'en-US',
      'es-CO',
    ]);
  });

  it('can rely on Intl to fall back to the language for a pair CLDR lacks', () => {
    expect(new Intl.NumberFormat('es-AQ').resolvedOptions().locale).toBe('es');
  });
});

describe.each(ALL)('formatting in %s', (_, locale, dataset) => {
  it('is pinned', () => {
    const money = [0, 5, 123450, -98765432, 290000000].map((minor) => ({
      minor,
      exact: formatMoney(minor, locale, dataset),
      signed: formatMoney(minor, locale, dataset, { signed: true }),
      rounded: formatRoundedMoney(minor, locale, dataset),
      compact: formatCompactMoney(minor, locale, dataset),
    }));
    const other = {
      filterAmounts: [25, 25.5, 9.999].map((n) => formatAmount(n, locale, dataset)),
      counts: [
        formatCount(1027, locale, dataset),
        formatCount(-3, locale, dataset, { signed: true }),
      ],
      percents: [
        formatPercent(0.12345, locale, dataset),
        formatPercent(0.12345, locale, dataset, { decimals: 0 }),
        formatPercent(-0.4, locale, dataset, { signed: true }),
        formatPercent(1.5, locale, dataset, { signed: true }),
      ],
      dates: [
        formatLongDate('2026-12-05', locale, dataset),
        formatLongDate('2026-12-05', locale, dataset, { year: false }),
        formatShortDate('2026-12-05', locale, dataset),
        formatDateRange({ from: '2026-12-01', to: '2026-12-15' }, locale, dataset),
        formatDateRange({ from: '2026-12-01', to: '2026-12-01' }, locale, dataset),
        formatDateRange({ from: '2025-12-15', to: '2026-01-10' }, locale, dataset),
      ],
    };
    expect(JSON.parse(visible(JSON.stringify({ money, other })))).toMatchSnapshot();
  });

  it('gives buckets the year only when the range crosses one', () => {
    const within = { from: '2026-10-20', to: '2026-12-15' };
    const across = { from: '2025-11-20', to: '2026-12-15' };
    const labels = (range: typeof within) =>
      (['day', 'week', 'month'] as const).map((bucket) =>
        visible(formatBucket('2026-11-01', bucket, range, locale, dataset)),
      );
    for (const label of labels(within)) expect(label).not.toContain('2026');
    for (const label of labels(across)) expect(label).toContain('2026');
    expect([labels(within), labels(across)]).toMatchSnapshot();
  });
});

describe('Colombian Spanish', () => {
  it('names months in short dates and writes the amounts of one axis alike', () => {
    expect(formatShortDate('2026-08-01', 'es', co)).toBe('1 de ago de 2026');
    const ticks = [0, 100_000, 1_200_000, 98_700_000].map((minor) =>
      formatCompactMoney(minor, 'es', co),
    );
    expect(ticks.map(visible)).toEqual(['$0', '$1⍽K', '$12⍽K', '$987⍽K']);
  });
});

describe('signs', () => {
  it('are on gains only when asked for, and never on zero', () => {
    expect(formatCount(4, 'en', us)).toBe('4');
    expect(formatCount(4, 'en', us, { signed: true })).toBe('+4');
    expect(formatCount(0, 'en', us, { signed: true })).toBe('0');
    expect(formatPercent(0, 'es', co, { signed: true })).toBe('0%');
  });
});

describe('rounding for prose', () => {
  it('rounds a fall as it does an equal rise', () => {
    expect(formatRoundedMoney(123_450, 'en', us)).toBe('$1,235');
    expect(formatRoundedMoney(-123_450, 'en', us)).toBe('-$1,235');
    expect(formatRoundedMoney(-150_000, 'en', co)).toBe('-COP\u00a02,000');
    expect(formatRoundedMoney(-20, 'en', us, { signed: true })).toBe('$0');
  });

  it('is whole dollars, and thousands of pesos from 1,000', () => {
    expect(formatRoundedMoney(149, 'en', us)).toBe('$1');
    expect(formatRoundedMoney(99_900, 'en', co)).toBe('COP 999');
    expect(formatRoundedMoney(149_900, 'en', co)).toBe('COP 1,000');
    expect(formatRoundedMoney(150_000, 'en', co)).toBe('COP 2,000');
    expect(formatRoundedMoney(-13_488, 'en', us, { signed: true })).toBe('-$135');
  });
});
