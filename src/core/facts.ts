import { describePeriod, describeSpec, type DescribeDataset } from './describe.ts';
import {
  formatAmount,
  formatCount,
  formatMoney,
  formatPercent,
  formatRoundedMoney,
  formatShortDate,
  type Locale,
} from './format.ts';
import { unitEnd, type DateRange } from './period.ts';
import type { Change, Days, QueryResult, Unit } from './result.ts';
import type { Metric, Period, QuerySpec } from './spec.ts';

/**
 * `buildFacts(spec, result, locale, dataset)` (plan 7.6, 7.8): everything Explain may say. The
 * model gets these strings and no data; numbers.ts then checks its text against them. Facts are
 * built on the server from its own query, never taken from a client.
 */

export type FactKind = 'money' | 'count' | 'percent';

export type Fact = {
  /** What the number is, in the reader's language: "Money out", "Groceries: share of the total". */
  label: string;
  kind: FactKind;
  /** Minor units, a number of transactions, or a ratio. */
  raw: number;
  /** As the interface shows it: "$1,234.50", "12.3%". A change carries its sign. */
  formatted: string;
  /** For prose: "$1,235", "12%". The same as `formatted` when there is nothing to round. */
  rounded: string;
};

export type Facts = {
  locale: Locale;
  currency: 'USD' | 'COP';
  /** The interpretation sentence. */
  question: string;
  /** The answer's main number, if it has one; also in `numbers`. */
  main: Fact | null;
  numbers: Fact[];
  periods: FactPeriod[];
  /**
   * Wording that may hold digits without stating a result: merchants, categories, buckets, the
   * periods as asked, and the searched text in its quotes. "7-Eleven", "Dec 6 – 12".
   */
  phrases: string[];
  /** Days the answer names, besides the ends of its periods. */
  dates: string[];
  /** What the reader must be told, so a number isn't misread. */
  notes: string[];
};

export type FactPeriod = DateRange & {
  /** "this month", "in the past 30 days": as the spec put it. */
  phrase: string;
  /** The days with data it covers: "Dec 1 – 15, 2026". */
  label: string;
};

/** Trends with more buckets than this give their extremes and average only. */
const MAX_BUCKETS = 24;
/** Rows of a list that Explain may mention. */
const MAX_ROWS = 10;

const ES = {
  out: 'Dinero que salió',
  in: 'Dinero que entró',
  count: 'Movimientos',
  result: 'Resultado',
  total: {
    sum: 'Total',
    count: 'Total',
    avg: 'Promedio general por movimiento',
    max: 'El movimiento más grande de todos',
  },
  listSum: 'Suma de los movimientos',
  share: (label: string) => `${label}: parte del total`,
  transactionsIn: (label: string) => `${label}: movimientos`,
  previous: (label: string) => `${label}, periodo anterior`,
  previousPeriod: 'el periodo anterior',
  change: (label: string) => `${label}: cambio`,
  relative: (label: string) => `${label}: cambio en porcentaje`,
  others: (groups: number) => `Otros (${String(groups)})`,
  groups: 'Grupos reunidos en "Otros"',
  min: 'Filtro: monto mínimo',
  max: 'Filtro: monto máximo',
  limit: 'Máximo de resultados pedido',
  highest: (label: string) => `El más alto: ${label}`,
  lowest: (label: string) => `El más bajo: ${label}`,
  average: { day: 'Promedio por día', week: 'Promedio por semana', month: 'Promedio por mes' },
  averageOfAverages: {
    day: 'Promedio de los promedios diarios',
    week: 'Promedio de los promedios semanales',
    month: 'Promedio de los promedios mensuales',
  },
  averageOfLargest: {
    day: 'Promedio del movimiento más grande de cada día',
    week: 'Promedio del movimiento más grande de cada semana',
    month: 'Promedio del movimiento más grande de cada mes',
  },
  truncated: (from: string) => `Solo hay datos desde el ${from}: el periodo está incompleto.`,
  partialComparison: (from: string) =>
    `Solo hay datos desde el ${from}: la comparación está incompleta.`,
  aligned: 'Uno de los periodos no ha terminado: se comparan los mismos días de cada uno.',
  inProgress: 'Uno de los periodos no ha terminado: solo cuentan sus días hasta ahora.',
  noDataFor: (period: string) => `Sin datos, así que no hay comparación: ${period}.`,
  noComparison: 'Todavía no hay datos para comparar.',
  partialBuckets: (labels: string) => `Solo cuentan algunos de los días de: ${labels}.`,
  noData: 'No hay datos para este periodo.',
};
const EN: typeof ES = {
  out: 'Money out',
  in: 'Money in',
  count: 'Transactions',
  result: 'Result',
  total: {
    sum: 'Total',
    count: 'Total',
    avg: 'Overall average per transaction',
    max: 'Largest transaction overall',
  },
  listSum: 'Sum of the transactions',
  share: (label) => `${label}: share of the total`,
  transactionsIn: (label) => `${label}: transactions`,
  previous: (label) => `${label}, previous period`,
  previousPeriod: 'the previous period',
  change: (label) => `${label}: change`,
  relative: (label) => `${label}: change as a percentage`,
  others: (groups) => `Other (${String(groups)})`,
  groups: 'Groups merged into "Other"',
  min: 'Filter: smallest amount',
  max: 'Filter: largest amount',
  limit: 'Most results asked for',
  highest: (label) => `Highest: ${label}`,
  lowest: (label) => `Lowest: ${label}`,
  average: { day: 'Average per day', week: 'Average per week', month: 'Average per month' },
  averageOfAverages: {
    day: 'Average of the daily averages',
    week: 'Average of the weekly averages',
    month: 'Average of the monthly averages',
  },
  averageOfLargest: {
    day: 'Average of the largest transaction of each day',
    week: 'Average of the largest transaction of each week',
    month: 'Average of the largest transaction of each month',
  },
  truncated: (from) => `Data starts on ${from}: the period is incomplete.`,
  partialComparison: (from) => `Data starts on ${from}: the comparison is incomplete.`,
  aligned: 'One period is not over yet: the same days of each are compared.',
  inProgress: 'One of the periods is not over yet: only its days so far count.',
  noDataFor: (period) => `No data, so there is no comparison: ${period}.`,
  noComparison: 'There is no data to compare yet.',
  partialBuckets: (labels) => `Only some of the days count in: ${labels}.`,
  noData: 'There is no data for this period.',
};
const LABELS: Record<Locale, typeof ES> = { en: EN, es: ES };

/** Writes facts in one language and currency, and collects them. */
function writer(locale: Locale, dataset: DescribeDataset) {
  const numbers: Fact[] = [];
  const add = (fact: Fact) => {
    numbers.push(fact);
    return fact;
  };
  return {
    numbers,
    value(label: string, unit: Unit, raw: number, signed = false): Fact {
      const options = { signed };
      const formatted =
        unit === 'money'
          ? formatMoney(raw, locale, dataset, options)
          : formatCount(raw, locale, dataset, options);
      return add({
        label,
        kind: unit,
        raw,
        formatted,
        rounded: unit === 'money' ? formatRoundedMoney(raw, locale, dataset, options) : formatted,
      });
    },
    /** A bound from the filters, in major units. */
    bound(label: string, amount: number): Fact {
      const formatted = formatAmount(amount, locale, dataset);
      return add({ label, kind: 'money', raw: amount * 100, formatted, rounded: formatted });
    },
    percent(label: string, raw: number, signed = false): Fact {
      return add({
        label,
        kind: 'percent',
        raw,
        formatted: formatPercent(raw, locale, dataset, { signed }),
        rounded: formatPercent(raw, locale, dataset, { signed, decimals: 0 }),
      });
    },
  };
}

export function buildFacts(
  spec: QuerySpec,
  result: QueryResult,
  locale: Locale,
  dataset: DescribeDataset,
): Facts {
  const words = LABELS[locale];
  const write = writer(locale, dataset);
  const phrases = new Set<string>();
  const dates = new Set<string>();
  const notes: string[] = [];
  const periods: FactPeriod[] = [];
  let main: Fact | null = null;

  const asked = (period: Period | undefined) => {
    const { phrase, noun } = describePeriod(period, locale, dataset);
    // Without its article, since Spanish joins it to what precedes: "frente al 13 de enero".
    phrases.add(phrase).add(noun.replace(/^el /, ''));
  };
  const addPeriod = (covered: Days | null, phrase: string) => {
    if (covered) periods.push({ from: covered.from, to: covered.to, label: covered.label, phrase });
  };
  const addChange = (label: string, unit: Unit, change: Change | null) => {
    if (change === null) return;
    write.value(words.change(label), unit, change.absolute, true);
    if (change.relative !== null) write.percent(words.relative(label), change.relative, true);
  };
  const start = (covered: Days | null) =>
    covered?.truncated
      ? describePeriod({ type: 'range', from: covered.from, to: covered.from }, locale, dataset)
          .label
      : null;

  const { view, stats, days } = result;
  const metric: Metric = spec.view.kind === 'list' ? 'sum' : spec.view.metric;
  addPeriod(days, describePeriod(spec.filters.period, locale, dataset).phrase);
  asked(spec.filters.period);

  // With no data, the engines' zeros would read as "nothing was spent".
  const noData = days === null && view.kind !== 'compare';
  if (noData) notes.push(words.noData);
  else {
    switch (view.kind) {
      case 'list': {
        main = write.value(words.count, 'count', view.count);
        write.value(words.listSum, 'money', view.sumMinor);
        for (const row of view.rows.slice(0, MAX_ROWS)) {
          phrases.add(row.merchant).add(row.category);
          dates.add(row.postedOn);
          const day = formatShortDate(row.postedOn, locale, dataset);
          write.value(`${row.merchant}, ${day}`, 'money', Math.abs(row.amountMinor));
        }
        break;
      }
      case 'total': {
        if (view.value !== null) main = write.value(words.result, view.unit, view.value);
        break;
      }
      case 'breakdown': {
        if (view.total.value !== null) {
          main = write.value(words.total[metric], view.unit, view.total.value);
        }
        const groups = [
          ...view.items,
          ...(view.other ? [{ ...view.other, label: words.others(view.other.groups) }] : []),
        ];
        for (const group of groups) {
          if (group.value !== null) write.value(group.label, view.unit, group.value);
          if (group.share !== null) write.percent(words.share(group.label), group.share);
          if (view.unit === 'money') {
            write.value(words.transactionsIn(group.label), 'count', group.count);
          }
        }
        for (const item of view.items) phrases.add(item.label);
        if (view.other) write.value(words.groups, 'count', view.other.groups);
        break;
      }
      case 'trend': {
        if (view.average !== null) {
          const label =
            metric === 'avg'
              ? words.averageOfAverages
              : metric === 'max'
                ? words.averageOfLargest
                : words.average;
          const average = write.value(label[view.bucket], view.unit, view.average);
          // An average of averages answers no question by itself.
          if (metric === 'sum' || metric === 'count') main = average;
        }
        const filled = view.buckets.flatMap((b) =>
          b.value === null ? [] : [{ ...b, value: b.value }],
        );
        // A bucket cut short may well be the highest, but being the lowest would mean nothing.
        const whole = filled.filter((b) => !b.partial);
        const [highest] = [...filled].sort((a, b) => b.value - a.value);
        const [lowest] = whole.length > 1 ? [...whole].sort((a, b) => a.value - b.value) : [];
        const partial = view.buckets.filter((b) => b.partial).map((b) => b.label);
        for (const label of [highest?.label, lowest?.label, ...partial])
          if (label) phrases.add(label);
        if (partial.length > 0) notes.push(words.partialBuckets(partial.join(', ')));
        const named = view.buckets.length <= MAX_BUCKETS ? filled : [highest, lowest];
        for (const bucket of named) {
          if (!bucket || view.bucket === 'month') continue;
          dates.add(bucket.start).add(unitEnd(bucket.start, view.bucket));
        }
        if (highest) write.value(words.highest(highest.label), view.unit, highest.value);
        if (lowest) write.value(words.lowest(lowest.label), view.unit, lowest.value);
        if (view.buckets.length <= MAX_BUCKETS) {
          for (const bucket of filled) {
            phrases.add(bucket.label);
            write.value(bucket.label, view.unit, bucket.value);
          }
        }
        break;
      }
      case 'compare': {
        if (spec.view.kind !== 'compare') break; // buildResult has checked that they match
        const compared = spec.view.with;
        const { noun } = describePeriod(compared, locale, dataset);
        asked(compared);
        addPeriod(view.previousDays, noun);
        const sides = (
          label: string,
          item: Pick<typeof view, 'current' | 'previous' | 'change'>,
        ) => {
          const current =
            item.current.value === null ? null : write.value(label, view.unit, item.current.value);
          if (item.previous.value !== null) {
            write.value(`${label}, ${noun}`, view.unit, item.previous.value);
          }
          addChange(label, view.unit, item.change);
          return current;
        };
        main = sides(words.result, view);
        for (const item of view.items ?? []) {
          phrases.add(item.label);
          sides(item.label, item);
        }
        if (view.currentDays === null && view.previousDays === null) notes.push(words.noComparison);
        else if (view.currentDays === null || view.previousDays === null) {
          const missing = view.currentDays === null ? spec.filters.period : compared;
          notes.push(words.noDataFor(describePeriod(missing, locale, dataset).noun));
        } else if (view.aligned) notes.push(words.aligned);
        else if (view.inProgress) notes.push(words.inProgress);
        const from = start(view.previousDays) ?? start(view.currentDays);
        if (from !== null) notes.push(words.partialComparison(from));
        break;
      }
    }

    // The stat tiles, shown with every answer. A direction with nothing in it is no fact: for a
    // question about refunds, "Money out: $0.00" would read as "nothing was spent". In a comparison,
    // the tiles' own previous period would be taken for the one compared. Their totals are left out
    // when they cover other days than the answer.
    const isComparison = view.kind === 'compare';
    const before = isComparison ? null : stats.previous;
    if (stats.days && days?.from === stats.days.from && days.to === stats.days.to) {
      const tiles = (
        [
          { key: 'outMinor', label: words.out, unit: 'money' },
          { key: 'inMinor', label: words.in, unit: 'money' },
          { key: 'count', label: words.count, unit: 'count' },
        ] as const
      ).filter(({ key }) => key === 'count' || stats[key] !== 0 || (before?.[key] ?? 0) !== 0);
      for (const { key, label, unit } of tiles) write.value(label, unit, stats[key]);
      if (before) {
        addPeriod(before.days, words.previousPeriod);
        for (const { key, label, unit } of tiles) {
          write.value(words.previous(label), unit, before[key]);
          addChange(label, unit, before.change[key]);
        }
      }
    }

    const truncatedFrom = isComparison ? null : start(days);
    // "Every day with data" isn't cut short by the data's start.
    if (truncatedFrom !== null) notes.push(words.truncated(truncatedFrom));
  }

  // What the question itself says, so that repeating it verifies.
  const { amount, text } = spec.filters;
  if (amount?.min !== undefined) write.bound(words.min, amount.min);
  if (amount?.max !== undefined) write.bound(words.max, amount.max);
  if ('limit' in spec.view && spec.view.limit !== undefined) {
    write.value(words.limit, 'count', spec.view.limit);
  }
  // Always in its quotes: a search for "5" must not let any "$5" through.
  if (text !== undefined) phrases.add(`“${text}”`);
  for (const id of spec.filters.merchants?.include ?? [])
    phrases.add(dataset.merchantName(id) ?? id);
  for (const id of spec.filters.merchants?.exclude ?? [])
    phrases.add(dataset.merchantName(id) ?? id);

  return {
    locale,
    currency: dataset.currency,
    question: describeSpec(spec, locale, dataset).sentence,
    main,
    numbers: write.numbers,
    periods,
    phrases: [...phrases],
    dates: [...dates],
    notes,
  };
}
