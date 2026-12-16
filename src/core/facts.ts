import { describePeriod, describeSpec, type DescribeDataset } from './describe.ts';
import {
  formatAmount,
  formatCount,
  formatMoney,
  formatPercent,
  formatRoundedMoney,
  type Locale,
} from './format.ts';
import type { DateRange } from './period.ts';
import type { Change, Days, QueryResult, Unit } from './result.ts';
import type { Period, QuerySpec } from './spec.ts';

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
  total: 'Total',
  listSum: 'Suma de los movimientos',
  share: (label: string) => `${label}: parte del total`,
  transactionsIn: (label: string) => `${label}: movimientos`,
  previous: (label: string) => `${label}, periodo anterior`,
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
  truncated: (from: string) => `Solo hay datos desde el ${from}: el periodo está incompleto.`,
  partialComparison: (from: string) =>
    `Solo hay datos desde el ${from}: la comparación está incompleta.`,
  inProgress: 'Uno de los periodos no ha terminado: se comparan los mismos días de cada uno.',
  partialBuckets: (labels: string) => `Solo cuentan algunos de los días de: ${labels}.`,
  noData: 'No hay datos para este periodo.',
};
const EN: typeof ES = {
  out: 'Money out',
  in: 'Money in',
  count: 'Transactions',
  result: 'Result',
  total: 'Total',
  listSum: 'Sum of the transactions',
  share: (label) => `${label}: share of the total`,
  transactionsIn: (label) => `${label}: transactions`,
  previous: (label) => `${label}, previous period`,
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
  truncated: (from) => `Data starts on ${from}: the period is incomplete.`,
  partialComparison: (from) => `Data starts on ${from}: the comparison is incomplete.`,
  inProgress: 'One period is not over yet: the same days of each are compared.',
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
  const notes: string[] = [];
  const periods: FactPeriod[] = [];
  let main: Fact | null = null;

  const asked = (period: Period | undefined) => {
    const { phrase, noun } = describePeriod(period, locale, dataset);
    phrases.add(phrase).add(noun);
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
  addPeriod(days, describePeriod(spec.filters.period, locale, dataset).phrase);
  asked(spec.filters.period);

  switch (view.kind) {
    case 'list': {
      main = write.value(words.count, 'count', view.count);
      write.value(words.listSum, 'money', view.sumMinor);
      for (const row of view.rows.slice(0, MAX_ROWS)) {
        phrases.add(row.merchant).add(row.category);
        write.value(row.merchant, 'money', Math.abs(row.amountMinor));
      }
      break;
    }
    case 'total': {
      if (view.value !== null) main = write.value(words.result, view.unit, view.value);
      break;
    }
    case 'breakdown': {
      if (view.total.value !== null) main = write.value(words.total, view.unit, view.total.value);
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
        main = write.value(words.average[view.bucket], view.unit, view.average);
      }
      const filled = view.buckets.flatMap((b) =>
        b.value === null ? [] : [{ ...b, value: b.value }],
      );
      // A bucket cut short may well be the highest, but being the lowest would mean nothing.
      const whole = filled.filter((b) => !b.partial);
      const [highest] = [...filled].sort((a, b) => b.value - a.value);
      const [lowest] = [...(whole.length > 0 ? whole : filled)].sort((a, b) => a.value - b.value);
      const partial = view.buckets.filter((b) => b.partial).map((b) => b.label);
      for (const label of [highest?.label, lowest?.label, ...partial])
        if (label) phrases.add(label);
      if (partial.length > 0) notes.push(words.partialBuckets(partial.join(', ')));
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
      if (spec.view.kind === 'compare') {
        asked(spec.view.with);
        addPeriod(view.previousDays, describePeriod(spec.view.with, locale, dataset).noun);
      }
      const sides = (label: string, item: Pick<typeof view, 'current' | 'previous' | 'change'>) => {
        const current =
          item.current.value === null ? null : write.value(label, view.unit, item.current.value);
        if (item.previous.value !== null) {
          write.value(words.previous(label), view.unit, item.previous.value);
        }
        addChange(label, view.unit, item.change);
        return current;
      };
      main = sides(words.result, view);
      for (const item of view.items ?? []) {
        phrases.add(item.label);
        sides(item.label, item);
      }
      if (view.inProgress) notes.push(words.inProgress);
      const from = start(view.previousDays) ?? start(view.currentDays);
      if (from !== null) notes.push(words.partialComparison(from));
      break;
    }
  }

  // The stat tiles, shown with every answer. A direction the filter leaves out is no fact: its
  // zero would read as "nothing came in".
  const { direction } = spec.filters;
  const tiles = [
    ...(direction === 'in' ? [] : [{ key: 'outMinor', label: words.out, unit: 'money' } as const]),
    ...(direction === 'out' ? [] : [{ key: 'inMinor', label: words.in, unit: 'money' } as const]),
    { key: 'count', label: words.count, unit: 'count' } as const,
  ];
  for (const { key, label, unit } of tiles) write.value(label, unit, stats[key]);
  if (stats.previous) {
    const { days: before, change } = stats.previous;
    addPeriod(before, before.label);
    for (const { key, label, unit } of tiles) {
      write.value(words.previous(label), unit, stats.previous[key]);
      addChange(label, unit, change[key]);
    }
  }

  const truncatedFrom = view.kind === 'compare' ? null : start(days);
  // "Every day with data" isn't cut short by the data's start.
  if (truncatedFrom !== null) notes.push(words.truncated(truncatedFrom));
  if (days === null) notes.push(words.noData);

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
    notes,
  };
}
