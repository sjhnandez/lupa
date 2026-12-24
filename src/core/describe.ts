import {
  formatAmount,
  formatDateRange,
  formatLongDate,
  formatShortDate,
  intlLocale,
  type FormatDataset,
  type Locale,
} from './format.ts';
import { groupSort } from './query.ts';
import type { Filters, Kind, Metric, Period, QuerySpec, View, Weekday } from './spec.ts';

/**
 * `describeSpec(spec, locale, dataset)` (plan 7.3, 4.5): the interpretation sentence under the
 * controls, and a short label for each control's value. Code writes every word (plan 4.6). The
 * Spanish phrase table defines a type the English one must satisfy, so neither can lack a phrase
 * (ADR 0002 records why these live here rather than in messages/). Specs reaching here have
 * passed validateSpec; an id with no name falls back to the id.
 */

export type { Locale };

/** What describing needs from a dataset: its currency and the names of its ids. */
export type DescribeDataset = FormatDataset & {
  categoryName(id: string, locale: Locale): string | undefined;
  merchantName(id: string): string | undefined;
  accountName(id: string, locale: Locale): string | undefined;
};

export type SpecLabels = {
  period: string;
  direction: string;
  kinds: string | null;
  categories: string | null;
  merchants: string | null;
  accounts: string | null;
  amount: string | null;
  weekdays: string | null;
  text: string | null;
  view: string;
  metric: string | null;
};

export type SpecDescription = { sentence: string; labels: SpecLabels };

type Unit = 'day' | 'week' | 'month' | 'quarter' | 'year';
/**
 * What a spec counts. `plural` may be a mass noun ("spending"); `count` is always countable
 * ("expenses"), for "number of" and ranked lists. Spanish agreement follows `feminine`. `one` is for a list of one when `singular` can't
 * say it: the singular of several kinds ("purchase or refund"), in Spanish with their articles.
 */
type Noun = { plural: string; count: string; singular: string; feminine: boolean; one?: string };
/** Which English preposition a category takes: "spending on", "money in from", "purchases in". */
type NounKind = 'spending' | 'moneyIn' | 'other';
type GroupSort = 'value_desc' | 'value_asc' | 'label';

const noun = (plural: string, singular: string, feminine = false, count = plural): Noun => ({
  plural,
  count,
  singular,
  feminine,
});

const KIND_NOUNS: Record<Locale, Record<Kind, Noun>> = {
  en: {
    purchase: noun('purchases', 'purchase'),
    refund: noun('refunds', 'refund'),
    income: noun('income', 'income payment', false, 'income payments'),
    transfer: noun('transfers', 'transfer'),
    fee: noun('fees', 'fee'),
    interest: noun('interest', 'interest payment', false, 'interest payments'),
  },
  es: {
    purchase: noun('compras', 'compra', true),
    refund: noun('reembolsos', 'reembolso'),
    income: noun('ingresos', 'ingreso'),
    transfer: noun('transferencias', 'transferencia', true),
    fee: noun('comisiones', 'comisión', true),
    interest: noun('intereses', 'pago de intereses'),
  },
};

const UNITS: Record<Locale, Record<Unit, { one: string; many: string; feminine: boolean }>> = {
  en: {
    day: { one: 'day', many: 'days', feminine: false },
    week: { one: 'week', many: 'weeks', feminine: false },
    month: { one: 'month', many: 'months', feminine: false },
    quarter: { one: 'quarter', many: 'quarters', feminine: false },
    year: { one: 'year', many: 'years', feminine: false },
  },
  es: {
    day: { one: 'día', many: 'días', feminine: false },
    week: { one: 'semana', many: 'semanas', feminine: true },
    month: { one: 'mes', many: 'meses', feminine: false },
    quarter: { one: 'trimestre', many: 'trimestres', feminine: false },
    year: { one: 'año', many: 'años', feminine: false },
  },
};

const WEEKDAY_NAMES: Record<Locale, Record<Weekday, { plural: string; short: string }>> = {
  en: {
    mon: { plural: 'Mondays', short: 'Mon' },
    tue: { plural: 'Tuesdays', short: 'Tue' },
    wed: { plural: 'Wednesdays', short: 'Wed' },
    thu: { plural: 'Thursdays', short: 'Thu' },
    fri: { plural: 'Fridays', short: 'Fri' },
    sat: { plural: 'Saturdays', short: 'Sat' },
    sun: { plural: 'Sundays', short: 'Sun' },
  },
  es: {
    mon: { plural: 'lunes', short: 'lun' },
    tue: { plural: 'martes', short: 'mar' },
    wed: { plural: 'miércoles', short: 'mié' },
    thu: { plural: 'jueves', short: 'jue' },
    fri: { plural: 'viernes', short: 'vie' },
    sat: { plural: 'sábados', short: 'sáb' },
    sun: { plural: 'domingos', short: 'dom' },
  },
};

/** Spanish "a" before "el" contracts to "al". */
const toPhrase = (phrase: string) =>
  phrase.startsWith('el ') ? `al ${phrase.slice(3)}` : `a ${phrase}`;
const art = (n: Noun) => (n.feminine ? 'las' : 'los');
const theOne = (n: Noun) => n.one ?? `${n.feminine ? 'la' : 'el'} ${n.singular}`;
const agree = (n: Noun, masculine: string, feminine: string) => (n.feminine ? feminine : masculine);
const esFirst = (limit: number, n: Noun) =>
  limit === 1
    ? agree(n, 'el primero', 'la primera')
    : `${art(n)} ${String(limit)} ${agree(n, 'primeros', 'primeras')}`;
const esLastUnit = (u: Unit) =>
  `${UNITS.es[u].feminine ? 'la' : 'el'} ${UNITS.es[u].one} ${UNITS.es[u].feminine ? 'pasada' : 'pasado'}`;

/**
 * Every other phrase. Spanish defines the shape, since its phrases need the most arguments (a
 * noun's grammatical gender); English must match it, so neither can lack a phrase.
 */
const ES = {
  spending: noun('gastos', 'gasto'),
  moneyIn: noun('entradas de dinero', 'entrada de dinero', true),
  transactions: noun('movimientos', 'movimiento'),
  total: (n: Noun) => `total de ${n.plural}`,
  count: (n: Noun) => `número de ${n.count}`,
  avg: (n: Noun) => `promedio por ${n.singular}`,
  max: (n: Noun) => `${n.singular} más grande`,
  one: theOne,
  largest: (limit: number | undefined, n: Noun) =>
    limit === 1
      ? `${theOne(n)} más grande`
      : `${limit === undefined ? '' : `${art(n)} ${String(limit)} `}${n.count} más grandes`,
  smallest: (limit: number | undefined, n: Noun) =>
    limit === 1
      ? `${theOne(n)} más ${agree(n, 'pequeño', 'pequeña')}`
      : `${limit === undefined ? '' : `${art(n)} ${String(limit)} `}${n.count} más ${agree(n, 'pequeños', 'pequeñas')}`,
  newest: (limit: number | undefined, n: Noun) => {
    if (limit === undefined) return `primero ${art(n)} más recientes`;
    if (limit === 1) return `${agree(n, 'el', 'la')} más reciente`;
    return `${art(n)} ${String(limit)} más recientes`;
  },
  oldest: (limit: number | undefined, n: Noun) =>
    limit === undefined
      ? `primero ${art(n)} más ${agree(n, 'antiguos', 'antiguas')}`
      : esFirst(limit, n),
  byMerchant: (descending: boolean, limit: number | undefined, n: Noun) =>
    `${agree(n, 'ordenados', 'ordenadas')} por comercio${descending ? ', de la Z a la A' : ''}${
      limit === undefined ? '' : `, ${esFirst(limit, n)}`
    }`,
  groupOrder: (sort: GroupSort, limit: number | undefined): string | null => {
    if (limit === 1) {
      if (sort === 'value_asc') return 'el menor';
      if (sort === 'label') return 'el primero por nombre';
      return 'el mayor';
    }
    if (limit !== undefined) {
      if (sort === 'value_asc') return `los ${String(limit)} menores`;
      if (sort === 'label') return `los ${String(limit)} primeros por nombre`;
      return `los ${String(limit)} mayores`;
    }
    if (sort === 'value_asc') return 'de menor a mayor';
    if (sort === 'label') return 'en orden alfabético';
    return null;
  },
  weekOrder: (limit: number | undefined) =>
    `en el orden de la semana${
      limit === undefined ? '' : limit === 1 ? ', el primero' : `, los ${String(limit)} primeros`
    }`,
  biggestChanges: (limit: number) =>
    limit === 1 ? 'el mayor cambio' : `los ${String(limit)} mayores cambios`,
  inCategories: (_kind: NounKind, names: string) => `en ${names}`,
  exceptCategories: (names: string) => `excepto ${names}`,
  atMerchants: (names: string) => `en ${names}`,
  exceptMerchants: (names: string) => `excepto en ${names}`,
  accounts: (names: string) => `con ${names}`,
  over: (amount: string) => `de más de ${amount}`,
  under: (amount: string) => `de menos de ${amount}`,
  between: (min: string, max: string) => `de entre ${min} y ${max}`,
  weekends: 'los fines de semana',
  weekdaysOnly: 'entre semana',
  onDays: (names: string) => `los ${names}`,
  text: (text: string) => `con “${text}” en la descripción`,
  withTransfers: 'incluidas las transferencias',
  by: (what: string) => `por ${what}`,
  comparedWith: (period: string) => `frente ${toPhrase(period)}`,
  breakdownBy: {
    category: 'subcategoría',
    parent_category: 'categoría',
    merchant: 'comercio',
    account: 'cuenta',
    weekday: 'día de la semana',
  },
  bucket: { day: 'día', week: 'semana', month: 'mes' },
  // Periods: noun phrases ("los últimos 30 días"); `within` makes them read in the sentence.
  allDates: 'todas las fechas',
  acrossAllDates: 'en todas las fechas',
  today: 'hoy',
  yesterday: 'ayer',
  thisUnit: (u: Unit) => `${UNITS.es[u].feminine ? 'esta' : 'este'} ${UNITS.es[u].one}`,
  lastUnit: esLastUnit,
  unitsAgo: (k: number, u: Unit) => `hace ${String(k)} ${UNITS.es[u].many}`,
  lastNUnits: (n: number, u: Unit) =>
    `${UNITS.es[u].feminine ? 'las últimas' : 'los últimos'} ${String(n)} ${UNITS.es[u].many}`,
  pastNDays: (n: number) => `los últimos ${String(n)} días`,
  within: (period: string) => `en ${period}`,
  /** Units `start` back through `end` back, `end` ≥ 1: "de hace 5 meses al mes pasado". */
  unitsSpan: (start: number, end: number, u: Unit) => {
    const last =
      end > 1 ? `hace ${String(end)} ${UNITS.es[u].many}` : u === 'day' ? 'ayer' : esLastUnit(u);
    return `de hace ${String(start)} ${UNITS.es[u].many} ${toPhrase(last)}`;
  },
  since: (date: string) => `desde el ${date}`,
  on: (date: string) => `el ${date}`,
  /** One day as a noun: "el 1 de agosto de 2026". */
  aDay: (date: string) => `el ${date}`,
  fromTo: (from: string, to: string) => `del ${from} al ${to}`,
  /** A span used as a noun: "el periodo del 1 al 31 de agosto". */
  thePeriod: (span: string) => `el periodo ${span}`,
  // Labels.
  labelAllDates: 'Todas las fechas',
  labelSince: (date: string) => `Desde el ${date}`,
  directionOut: 'Salidas',
  directionIn: 'Entradas',
  directionBoth: 'Entradas y salidas',
  labelExcept: (names: string) => `excepto ${names}`,
  labelOver: (amount: string) => `Más de ${amount}`,
  labelUnder: (amount: string) => `Menos de ${amount}`,
  labelWeekends: 'Fines de semana',
  labelWeekdays: 'Entre semana',
  viewList: 'Movimientos',
  viewTotal: 'Total',
  viewBreakdown: (by: string) => `Desglose por ${by}`,
  viewTrend: (bucket: string) => `Tendencia por ${bucket}`,
  viewCompare: (period: string) => `Comparar con ${period}`,
  metric: { sum: 'Suma', count: 'Cantidad', avg: 'Promedio', max: 'Máximo' },
  kindLabel: {
    purchase: 'Compras',
    refund: 'Reembolsos',
    income: 'Ingresos',
    transfer: 'Transferencias',
    fee: 'Comisiones',
    interest: 'Intereses',
  },
};

/** "the latest 3", but "the latest one". */
const enSome = (which: string, limit: number) =>
  `the ${which} ${limit === 1 ? 'one' : String(limit)}`;
const enOne = (n: Noun) => n.one ?? n.singular;

/** English must match the Spanish table's shape. */
const EN: typeof ES = {
  spending: noun('spending', 'expense', false, 'expenses'),
  moneyIn: noun('money in', 'payment received', false, 'payments received'),
  transactions: noun('transactions', 'transaction'),
  total: (n) => `total ${n.plural}`,
  count: (n) => `number of ${n.count}`,
  avg: (n) => `average ${n.singular}`,
  max: (n) => `largest ${n.singular}`,
  one: enOne,
  largest: (limit, n) => {
    if (limit === 1) return `the largest ${enOne(n)}`;
    return limit === undefined ? `largest ${n.count}` : `the ${String(limit)} largest ${n.count}`;
  },
  smallest: (limit, n) => {
    if (limit === 1) return `the smallest ${enOne(n)}`;
    return limit === undefined ? `smallest ${n.count}` : `the ${String(limit)} smallest ${n.count}`;
  },
  newest: (limit) => (limit === undefined ? 'newest first' : enSome('latest', limit)),
  oldest: (limit) => (limit === undefined ? 'oldest first' : enSome('first', limit)),
  byMerchant: (descending, limit) =>
    `by merchant name${descending ? ', Z to A' : ''}${limit === undefined ? '' : `, ${enSome('first', limit)}`}`,
  groupOrder: (sort, limit) => {
    if (limit !== undefined) {
      if (sort === 'value_asc') return enSome('bottom', limit);
      if (sort === 'label') return `${enSome('first', limit)} by name`;
      return enSome('top', limit);
    }
    if (sort === 'value_asc') return 'smallest first';
    if (sort === 'label') return 'in alphabetical order';
    return null;
  },
  weekOrder: (limit) =>
    `in weekday order${limit === undefined ? '' : `, ${enSome('first', limit)}`}`,
  biggestChanges: (limit) =>
    limit === 1 ? 'the biggest change' : `the ${String(limit)} biggest changes`,
  inCategories: (kind, names) =>
    `${kind === 'spending' ? 'on' : kind === 'moneyIn' ? 'from' : 'in'} ${names}`,
  exceptCategories: (names) => `excluding ${names}`,
  atMerchants: (names) => `at ${names}`,
  exceptMerchants: (names) => `except at ${names}`,
  accounts: (names) => `using ${names}`,
  over: (amount) => `over ${amount}`,
  under: (amount) => `under ${amount}`,
  between: (min, max) => `between ${min} and ${max}`,
  weekends: 'on weekends',
  weekdaysOnly: 'on weekdays',
  onDays: (names) => `on ${names}`,
  text: (text) => `with “${text}” in the description`,
  withTransfers: 'including transfers',
  by: (what) => `by ${what}`,
  comparedWith: (period) => `compared with ${period}`,
  breakdownBy: {
    category: 'subcategory',
    parent_category: 'category',
    merchant: 'merchant',
    account: 'account',
    weekday: 'day of the week',
  },
  bucket: { day: 'day', week: 'week', month: 'month' },
  allDates: 'all dates',
  acrossAllDates: 'across all dates',
  today: 'today',
  yesterday: 'yesterday',
  thisUnit: (u) => `this ${UNITS.en[u].one}`,
  lastUnit: (u) => `last ${UNITS.en[u].one}`,
  unitsAgo: (k, u) => `${String(k)} ${UNITS.en[u].many} ago`,
  lastNUnits: (n, u) => `the last ${String(n)} ${UNITS.en[u].many}`,
  pastNDays: (n) => `the past ${String(n)} days`,
  within: (period) => `in ${period}`,
  unitsSpan: (start, end, u) =>
    `from ${String(start)} ${UNITS.en[u].many} ago to ${
      end > 1
        ? `${String(end)} ${UNITS.en[u].many} ago`
        : u === 'day'
          ? 'yesterday'
          : `last ${UNITS.en[u].one}`
    }`,
  since: (date) => `since ${date}`,
  on: (date) => `on ${date}`,
  aDay: (date) => date,
  fromTo: (from, to) => `from ${from} to ${to}`,
  thePeriod: (span) => `the period ${span}`,
  labelAllDates: 'All dates',
  labelSince: (date) => `Since ${date}`,
  directionOut: 'Money out',
  directionIn: 'Money in',
  directionBoth: 'In and out',
  labelExcept: (names) => `except ${names}`,
  labelOver: (amount) => `Over ${amount}`,
  labelUnder: (amount) => `Under ${amount}`,
  labelWeekends: 'Weekends',
  labelWeekdays: 'Weekdays',
  viewList: 'Transactions',
  viewTotal: 'Total',
  viewBreakdown: (by) => `Breakdown by ${by}`,
  viewTrend: (bucket) => `Trend by ${bucket}`,
  viewCompare: (period) => `Compare with ${period}`,
  metric: { sum: 'Sum', count: 'Count', avg: 'Average', max: 'Largest' },
  kindLabel: {
    purchase: 'Purchases',
    refund: 'Refunds',
    income: 'Income',
    transfer: 'Transfers',
    fee: 'Fees',
    interest: 'Interest',
  },
};

const P: Record<Locale, typeof ES> = { en: EN, es: ES };

function capitalize(text: string, locale: string): string {
  return text.charAt(0).toLocaleUpperCase(locale) + text.slice(1);
}

function list(items: string[], locale: string, type: 'conjunction' | 'disjunction'): string {
  return new Intl.ListFormat(locale, { style: 'long', type }).format(items);
}

/**
 * A period as a noun phrase ("the past 30 days", "the period from August 1 to 31") when `asNoun`,
 * for "compared with …"; otherwise as it reads in the sentence ("in the past 30 days").
 */
function periodPhrase(
  period: Period | undefined,
  locale: Locale,
  dataset: Pick<FormatDataset, 'id'>,
  asNoun: boolean,
): string {
  const p = P[locale];
  if (period === undefined) return asNoun ? p.allDates : p.acrossAllDates;
  if (period.type === 'last_n_days') {
    if (period.n === 1) return p.today;
    return asNoun ? p.pastNDays(period.n) : p.within(p.pastNDays(period.n));
  }
  if (period.type === 'range') {
    const { from, to } = period;
    if (to === undefined) {
      const since = p.since(formatLongDate(from, locale, dataset));
      return asNoun ? p.thePeriod(since) : since;
    }
    if (from === to) {
      const day = formatLongDate(from, locale, dataset);
      return asNoun ? p.aDay(day) : p.on(day);
    }
    const sameYear = from.slice(0, 4) === to.slice(0, 4);
    const span = p.fromTo(
      formatLongDate(from, locale, dataset, { year: !sameYear }),
      formatLongDate(to, locale, dataset),
    );
    return asNoun ? p.thePeriod(span) : span;
  }
  const span = period.span ?? 1;
  const back = -period.offset;
  if (span === 1) {
    if (back === 0) return period.unit === 'day' ? p.today : p.thisUnit(period.unit);
    if (back === 1) return period.unit === 'day' ? p.yesterday : p.lastUnit(period.unit);
    return p.unitsAgo(back, period.unit);
  }
  if (back === span - 1) {
    const lastN = p.lastNUnits(span, period.unit);
    return asNoun ? lastN : p.within(lastN);
  }
  const between = p.unitsSpan(back, back - span + 1, period.unit);
  return asNoun ? p.thePeriod(between) : between;
}

function periodLabel(
  period: Period | undefined,
  locale: Locale,
  dataset: Pick<FormatDataset, 'id'>,
): string {
  const p = P[locale];
  if (period === undefined) return p.labelAllDates;
  if (period.type === 'range') {
    if (period.to === undefined) return p.labelSince(formatShortDate(period.from, locale, dataset));
    return formatDateRange({ from: period.from, to: period.to }, locale, dataset);
  }
  return capitalize(periodPhrase(period, locale, dataset, false), intlLocale(locale, dataset));
}

/** What the spec counts: the kinds it names, else its direction, else all transactions. */
function nounFor(filters: Filters, locale: Locale, intl: string): { n: Noun; kind: NounKind } {
  const p = P[locale];
  const kinds = filters.kinds ?? [];
  const [only] = kinds;
  if (kinds.length === 1 && only !== undefined) {
    return { n: KIND_NOUNS[locale][only], kind: 'other' };
  }
  if (kinds.length > 1) {
    const nouns = kinds.map((k) => KIND_NOUNS[locale][k]);
    return {
      n: {
        plural: list(
          nouns.map((x) => x.plural),
          intl,
          'conjunction',
        ),
        count: list(
          nouns.map((x) => x.count),
          intl,
          'conjunction',
        ),
        singular: p.transactions.singular,
        feminine: nouns.every((x) => x.feminine),
        one: list(nouns.map(p.one), intl, 'disjunction'),
      },
      kind: 'other',
    };
  }
  if (filters.direction === 'out') return { n: p.spending, kind: 'spending' };
  if (filters.direction === 'in') return { n: p.moneyIn, kind: 'moneyIn' };
  return { n: p.transactions, kind: 'other' };
}

function names(
  ids: readonly string[] | undefined,
  name: (id: string) => string | undefined,
): string[] {
  return (ids ?? []).map((id) => name(id) ?? id);
}

function weekdayPhrases(days: readonly Weekday[], locale: Locale, intl: string) {
  const p = P[locale];
  const set = new Set(days);
  const exactly = (wanted: Weekday[]) =>
    wanted.length === set.size && wanted.every((d) => set.has(d));
  if (exactly(['sat', 'sun'])) return { sentence: p.weekends, label: p.labelWeekends };
  if (exactly(['mon', 'tue', 'wed', 'thu', 'fri'])) {
    return { sentence: p.weekdaysOnly, label: p.labelWeekdays };
  }
  const ordered = (['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const).filter((d) =>
    set.has(d),
  );
  return {
    sentence: p.onDays(
      list(
        ordered.map((d) => WEEKDAY_NAMES[locale][d].plural),
        intl,
        'conjunction',
      ),
    ),
    label: ordered.map((d) => WEEKDAY_NAMES[locale][d].short).join(', '),
  };
}

function head(view: View, n: Noun, locale: Locale): string {
  const p = P[locale];
  if (view.kind === 'list') {
    if (view.sort?.by === 'amount') {
      return view.sort.dir === 'desc' ? p.largest(view.limit, n) : p.smallest(view.limit, n);
    }
    return n.count;
  }
  const metric: Metric = view.metric;
  if (metric === 'count') return p.count(n);
  if (metric === 'avg') return p.avg(n);
  if (metric === 'max') return p.max(n);
  return view.kind === 'total' ? p.total(n) : n.plural;
}

/** What follows the period: a list's order or size, a breakdown's order or top N. */
function tail(view: View, n: Noun, locale: Locale): string | null {
  const p = P[locale];
  if (view.kind === 'list') {
    if (view.sort?.by === 'amount') return null;
    if (view.sort?.by === 'merchant') return p.byMerchant(view.sort.dir === 'desc', view.limit, n);
    return view.sort?.dir === 'asc' ? p.oldest(view.limit, n) : p.newest(view.limit, n);
  }
  if (view.kind === 'breakdown') {
    const sort = groupSort(view);
    if (view.by === 'weekday' && sort === 'label') return p.weekOrder(view.limit);
    return p.groupOrder(sort, view.limit);
  }
  return null;
}

/**
 * A period three ways: as it reads in the sentence ("in the past 30 days"), as a noun ("the past
 * 30 days", after "compared with") and as a control label ("In the past 30 days").
 */
export function describePeriod(
  period: Period | undefined,
  locale: Locale,
  dataset: Pick<DescribeDataset, 'id'>,
): { phrase: string; noun: string; label: string } {
  return {
    phrase: periodPhrase(period, locale, dataset, false),
    noun: periodPhrase(period, locale, dataset, true),
    label: periodLabel(period, locale, dataset),
  };
}

export function describeSpec(
  spec: QuerySpec,
  locale: Locale,
  dataset: DescribeDataset,
): SpecDescription {
  const p = P[locale];
  const intl = intlLocale(locale, dataset);
  const { filters, view } = spec;
  const { n, kind } = nounFor(filters, locale, intl);

  const included = names(filters.categories?.include, (id) => dataset.categoryName(id, locale));
  const excluded = names(filters.categories?.exclude, (id) => dataset.categoryName(id, locale));
  const merchantsIn = names(filters.merchants?.include, (id) => dataset.merchantName(id));
  const merchantsOut = names(filters.merchants?.exclude, (id) => dataset.merchantName(id));
  const accountNames = names(filters.accounts, (id) => dataset.accountName(id, locale));
  const money = (amount: number) => formatAmount(amount, locale, dataset);
  const { min, max } = filters.amount ?? {};
  const days = filters.weekdays?.length ? weekdayPhrases(filters.weekdays, locale, intl) : null;

  const parts: string[] = [head(view, n, locale)];
  if (included.length) parts.push(p.inCategories(kind, list(included, intl, 'conjunction')));
  if (excluded.length) parts.push(p.exceptCategories(list(excluded, intl, 'conjunction')));
  if (merchantsIn.length) parts.push(p.atMerchants(list(merchantsIn, intl, 'disjunction')));
  if (merchantsOut.length) parts.push(p.exceptMerchants(list(merchantsOut, intl, 'conjunction')));
  if (accountNames.length) parts.push(p.accounts(list(accountNames, intl, 'disjunction')));
  if (min !== undefined && max !== undefined) parts.push(p.between(money(min), money(max)));
  else if (min !== undefined) parts.push(p.over(money(min)));
  else if (max !== undefined) parts.push(p.under(money(max)));
  if (days) parts.push(days.sentence);
  if (filters.text !== undefined) parts.push(p.text(filters.text));
  if (filters.includeTransfers === true && !(filters.kinds ?? []).includes('transfer')) {
    parts.push(p.withTransfers);
  }
  if (view.kind === 'breakdown') parts.push(p.by(p.breakdownBy[view.by]));
  if (view.kind === 'trend') parts.push(p.by(p.bucket[view.bucket]));
  parts.push(periodPhrase(filters.period, locale, dataset, false));

  let sentence = parts.join(' ');
  if (view.kind === 'compare') {
    sentence += `, ${p.comparedWith(periodPhrase(view.with, locale, dataset, true))}`;
    if (view.by !== undefined && view.by !== 'none') {
      sentence += `, ${p.by(p.breakdownBy[view.by])}`;
      if (view.limit !== undefined) sentence += `, ${p.biggestChanges(view.limit)}`;
    }
  }
  const end = tail(view, n, locale);
  if (end !== null) sentence += `, ${end}`;

  const withExcept = (inc: string[], exc: string[]) => {
    if (!inc.length && !exc.length) return null;
    const except = exc.length ? p.labelExcept(exc.join(', ')) : '';
    return inc.length
      ? [inc.join(', '), except].filter(Boolean).join(', ')
      : capitalize(except, intl);
  };
  const viewLabel = (() => {
    switch (view.kind) {
      case 'list':
        return p.viewList;
      case 'total':
        return p.viewTotal;
      case 'breakdown':
        return p.viewBreakdown(p.breakdownBy[view.by]);
      case 'trend':
        return p.viewTrend(p.bucket[view.bucket]);
      case 'compare':
        return p.viewCompare(periodPhrase(view.with, locale, dataset, true));
    }
  })();

  return {
    sentence: `${capitalize(sentence, intl)}.`,
    labels: {
      period: periodLabel(filters.period, locale, dataset),
      direction:
        filters.direction === 'out'
          ? p.directionOut
          : filters.direction === 'in'
            ? p.directionIn
            : p.directionBoth,
      kinds: filters.kinds?.length ? filters.kinds.map((k) => p.kindLabel[k]).join(', ') : null,
      categories: withExcept(included, excluded),
      merchants: withExcept(merchantsIn, merchantsOut),
      accounts: accountNames.length ? accountNames.join(', ') : null,
      amount:
        min !== undefined && max !== undefined
          ? `${money(min)}–${money(max)}`
          : min !== undefined
            ? p.labelOver(money(min))
            : max !== undefined
              ? p.labelUnder(money(max))
              : null,
      weekdays: days?.label ?? null,
      text: filters.text === undefined ? null : `“${filters.text}”`,
      view: viewLabel,
      metric: view.kind === 'list' ? null : p.metric[view.metric],
    },
  };
}
