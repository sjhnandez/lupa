import type { Filters, Kind, Metric, Period, QuerySpec, View, Weekday } from './spec.ts';

/**
 * `describeSpec(spec, locale, dataset)` (plan 7.3, 4.5): the interpretation sentence under the
 * controls, and a short label for each control's value. Code writes every word (plan 4.6). The
 * Spanish phrase table defines a type the English one must satisfy, so neither can lack a phrase. Specs reaching
 * here have passed validateSpec; an id with no name falls back to the id.
 */

export type Locale = 'en' | 'es';

/** What describing needs from a dataset: its currency and the names of its ids. */
export type DescribeDataset = {
  id: 'us' | 'co';
  currency: 'USD' | 'COP';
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
/** A noun phrase for what is counted, with the forms the sentences need. */
type Noun = { plural: string; singular: string; feminine: boolean };

const KIND_NOUNS: Record<Locale, Record<Kind, Noun>> = {
  en: {
    purchase: { plural: 'purchases', singular: 'purchase', feminine: false },
    refund: { plural: 'refunds', singular: 'refund', feminine: false },
    income: { plural: 'income', singular: 'income payment', feminine: false },
    transfer: { plural: 'transfers', singular: 'transfer', feminine: false },
    fee: { plural: 'fees', singular: 'fee', feminine: false },
    interest: { plural: 'interest', singular: 'interest payment', feminine: false },
  },
  es: {
    purchase: { plural: 'compras', singular: 'compra', feminine: true },
    refund: { plural: 'reembolsos', singular: 'reembolso', feminine: false },
    income: { plural: 'ingresos', singular: 'ingreso', feminine: false },
    transfer: { plural: 'transferencias', singular: 'transferencia', feminine: true },
    fee: { plural: 'comisiones', singular: 'comisión', feminine: true },
    interest: { plural: 'intereses', singular: 'pago de intereses', feminine: false },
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

/**
 * Every other phrase. Spanish defines the shape, since its phrases need the most arguments (a
 * noun's grammatical gender); English must match it, so neither can lack a phrase.
 */
const ES = {
  spending: { plural: 'gastos', singular: 'gasto', feminine: false },
  moneyIn: { plural: 'entradas de dinero', singular: 'entrada de dinero', feminine: true },
  transactions: { plural: 'movimientos', singular: 'movimiento', feminine: false },
  total: (n: Noun) => `total de ${n.plural}`,
  count: (n: Noun) => `número de ${n.plural}`,
  avg: (n: Noun) => `promedio por ${n.singular}`,
  max: (n: Noun) => `${n.singular} más grande`,
  largest: (limit: number | undefined, n: Noun) =>
    limit === undefined
      ? `${n.plural} más grandes`
      : `${n.feminine ? 'las' : 'los'} ${String(limit)} ${n.plural} más grandes`,
  smallest: (limit: number | undefined, n: Noun) =>
    limit === undefined
      ? `${n.plural} más ${n.feminine ? 'pequeñas' : 'pequeños'}`
      : `${n.feminine ? 'las' : 'los'} ${String(limit)} ${n.plural} más ${n.feminine ? 'pequeñas' : 'pequeños'}`,
  newest: (limit: number | undefined, n: Noun) =>
    limit === undefined
      ? `primero ${n.feminine ? 'las' : 'los'} más recientes`
      : `${n.feminine ? 'las' : 'los'} ${String(limit)} más recientes`,
  oldest: (limit: number | undefined, n: Noun) =>
    limit === undefined
      ? `primero ${n.feminine ? 'las más antiguas' : 'los más antiguos'}`
      : `${n.feminine ? 'las' : 'los'} ${String(limit)} ${n.feminine ? 'primeras' : 'primeros'}`,
  byMerchantName: (n: Noun) => `ordenad${n.feminine ? 'as' : 'os'} por comercio`,
  inCategories: (_spending: boolean, names: string) => `en ${names}`,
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
  comparedWith: (period: string) =>
    `frente ${period.startsWith('el ') ? `al ${period.slice(3)}` : `a ${period}`}`,
  breakdownBy: {
    category: 'subcategoría',
    parent_category: 'categoría',
    merchant: 'comercio',
    account: 'cuenta',
    weekday: 'día de la semana',
  },
  bucket: { day: 'día', week: 'semana', month: 'mes' },
  allDates: 'en todas las fechas',
  today: 'hoy',
  yesterday: 'ayer',
  thisUnit: (u: Unit) => `${UNITS.es[u].feminine ? 'esta' : 'este'} ${UNITS.es[u].one}`,
  lastUnit: (u: Unit) =>
    `${UNITS.es[u].feminine ? 'la' : 'el'} ${UNITS.es[u].one} ${UNITS.es[u].feminine ? 'pasada' : 'pasado'}`,
  unitsAgo: (k: number, u: Unit) => `hace ${String(k)} ${UNITS.es[u].many}`,
  lastNUnits: (n: number, u: Unit) =>
    `en ${UNITS.es[u].feminine ? 'las últimas' : 'los últimos'} ${String(n)} ${UNITS.es[u].many}`,
  /** Units `start` back through `end` back, `end` ≥ 1: "de hace 5 meses al mes pasado". */
  unitsFrom: (start: number, end: number, u: Unit) => {
    const last = end === 1 ? ES.lastUnit(u) : `hace ${String(end)} ${UNITS.es[u].many}`;
    return `de hace ${String(start)} ${UNITS.es[u].many} ${last.startsWith('el ') ? `al ${last.slice(3)}` : `a ${last}`}`;
  },
  pastNDays: (n: number) => `en los últimos ${String(n)} días`,
  since: (date: string) => `desde el ${date}`,
  on: (date: string) => `el ${date}`,
  fromTo: (from: string, to: string) => `del ${from} al ${to}`,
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

/** English must match the Spanish table's shape. */
const EN: typeof ES = {
  spending: { plural: 'spending', singular: 'expense', feminine: false },
  moneyIn: { plural: 'money in', singular: 'payment received', feminine: false },
  transactions: { plural: 'transactions', singular: 'transaction', feminine: false },
  total: (n: Noun) => `total ${n.plural}`,
  count: (n: Noun) => `number of ${n.plural}`,
  avg: (n: Noun) => `average ${n.singular}`,
  max: (n: Noun) => `largest ${n.singular}`,
  largest: (limit: number | undefined, n: Noun) =>
    limit === undefined ? `largest ${n.plural}` : `the ${String(limit)} largest ${n.plural}`,
  smallest: (limit: number | undefined, n: Noun) =>
    limit === undefined ? `smallest ${n.plural}` : `the ${String(limit)} smallest ${n.plural}`,
  newest: (limit: number | undefined) =>
    limit === undefined ? 'newest first' : `the latest ${String(limit)}`,
  oldest: (limit: number | undefined) =>
    limit === undefined ? 'oldest first' : `the first ${String(limit)}`,
  byMerchantName: () => 'by merchant name',
  inCategories: (spending: boolean, names: string) => `${spending ? 'on' : 'in'} ${names}`,
  exceptCategories: (names: string) => `excluding ${names}`,
  atMerchants: (names: string) => `at ${names}`,
  exceptMerchants: (names: string) => `except at ${names}`,
  accounts: (names: string) => `using ${names}`,
  over: (amount: string) => `over ${amount}`,
  under: (amount: string) => `under ${amount}`,
  between: (min: string, max: string) => `between ${min} and ${max}`,
  weekends: 'on weekends',
  weekdaysOnly: 'on weekdays',
  onDays: (names: string) => `on ${names}`,
  text: (text: string) => `with “${text}” in the description`,
  withTransfers: 'including transfers',
  by: (what: string) => `by ${what}`,
  comparedWith: (period: string) => `compared with ${period}`,
  breakdownBy: {
    category: 'subcategory',
    parent_category: 'category',
    merchant: 'merchant',
    account: 'account',
    weekday: 'day of the week',
  },
  bucket: { day: 'day', week: 'week', month: 'month' },
  // Periods.
  allDates: 'across all dates',
  today: 'today',
  yesterday: 'yesterday',
  thisUnit: (u: Unit) => `this ${UNITS.en[u].one}`,
  lastUnit: (u: Unit) => `last ${UNITS.en[u].one}`,
  unitsAgo: (k: number, u: Unit) => `${String(k)} ${UNITS.en[u].many} ago`,
  lastNUnits: (n: number, u: Unit) => `in the last ${String(n)} ${UNITS.en[u].many}`,
  unitsFrom: (start: number, end: number, u: Unit) =>
    `from ${String(start)} ${UNITS.en[u].many} ago to ${end === 1 ? `last ${UNITS.en[u].one}` : `${String(end)} ${UNITS.en[u].many} ago`}`,
  pastNDays: (n: number) => `in the past ${String(n)} days`,
  since: (date: string) => `since ${date}`,
  on: (date: string) => `on ${date}`,
  fromTo: (from: string, to: string) => `from ${from} to ${to}`,
  // Labels.
  labelAllDates: 'All dates',
  labelSince: (date: string) => `Since ${date}`,
  directionOut: 'Money out',
  directionIn: 'Money in',
  directionBoth: 'In and out',
  labelExcept: (names: string) => `except ${names}`,
  labelOver: (amount: string) => `Over ${amount}`,
  labelUnder: (amount: string) => `Under ${amount}`,
  labelWeekends: 'Weekends',
  labelWeekdays: 'Weekdays',
  viewList: 'Transactions',
  viewTotal: 'Total',
  viewBreakdown: (by: string) => `Breakdown by ${by}`,
  viewTrend: (bucket: string) => `Trend by ${bucket}`,
  viewCompare: (period: string) => `Compare with ${period}`,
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

/** The Intl locale for formatting in this dataset and interface language (plan 6.1, 7.13). */
export function intlLocale(locale: Locale, dataset: Pick<DescribeDataset, 'id'>): string {
  if (locale === 'en') return 'en-US';
  return dataset.id === 'co' ? 'es-CO' : 'es-US';
}

function capitalize(text: string, locale: string): string {
  return text.charAt(0).toLocaleUpperCase(locale) + text.slice(1);
}

function list(items: string[], locale: string, type: 'conjunction' | 'disjunction'): string {
  return new Intl.ListFormat(locale, { style: 'long', type }).format(items);
}

/** A major-unit amount in the dataset's currency: COP without decimals, USD with cents if any. */
export function formatAmount(amount: number, locale: Locale, dataset: DescribeDataset): string {
  const digits = dataset.currency === 'COP' || Number.isInteger(amount) ? 0 : 2;
  return new Intl.NumberFormat(intlLocale(locale, dataset), {
    style: 'currency',
    currency: dataset.currency,
    currencyDisplay: 'narrowSymbol',
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(amount);
}

function dateParts(date: string): Date {
  return new Date(`${date}T00:00:00Z`);
}

/** A date written out ("August 1, 2026"); without its year when `withYear` is false. */
function longDate(date: string, intl: string, withYear: boolean): string {
  return new Intl.DateTimeFormat(intl, {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'long',
    ...(withYear ? { year: 'numeric' } : {}),
  }).format(dateParts(date));
}

function shortDate(date: string, intl: string): string {
  return new Intl.DateTimeFormat(intl, { timeZone: 'UTC', dateStyle: 'medium' }).format(
    dateParts(date),
  );
}

function periodPhrase(period: Period | undefined, locale: Locale, intl: string): string {
  const p = P[locale];
  if (period === undefined) return p.allDates;
  if (period.type === 'last_n_days') return period.n === 1 ? p.today : p.pastNDays(period.n);
  if (period.type === 'range') {
    if (period.to === undefined) return p.since(longDate(period.from, intl, true));
    if (period.from === period.to) return p.on(longDate(period.from, intl, true));
    const sameYear = period.from.slice(0, 4) === period.to.slice(0, 4);
    return p.fromTo(longDate(period.from, intl, !sameYear), longDate(period.to, intl, true));
  }
  const span = period.span ?? 1;
  const back = -period.offset;
  if (span === 1) {
    if (back === 0) return period.unit === 'day' ? p.today : p.thisUnit(period.unit);
    if (back === 1) return period.unit === 'day' ? p.yesterday : p.lastUnit(period.unit);
    return p.unitsAgo(back, period.unit);
  }
  if (back === span - 1) return p.lastNUnits(span, period.unit);
  return p.unitsFrom(back, back - span + 1, period.unit);
}

function periodLabel(period: Period | undefined, locale: Locale, intl: string): string {
  const p = P[locale];
  if (period === undefined) return p.labelAllDates;
  if (period.type === 'range') {
    if (period.to === undefined) return p.labelSince(shortDate(period.from, intl));
    return new Intl.DateTimeFormat(intl, { timeZone: 'UTC', dateStyle: 'medium' }).formatRange(
      dateParts(period.from),
      dateParts(period.to),
    );
  }
  return capitalize(periodPhrase(period, locale, intl), intl);
}

/** What the spec counts: the kinds it names, else its direction, else all transactions. */
function noun(filters: Filters, locale: Locale, intl: string): Noun {
  const p = P[locale];
  const kinds = filters.kinds ?? [];
  const [only] = kinds;
  if (kinds.length === 1 && only !== undefined) return KIND_NOUNS[locale][only];
  if (kinds.length > 1) {
    return {
      plural: list(
        kinds.map((k) => KIND_NOUNS[locale][k].plural),
        intl,
        'conjunction',
      ),
      singular: p.transactions.singular,
      feminine: false,
    };
  }
  if (filters.direction === 'out') return p.spending;
  if (filters.direction === 'in') return p.moneyIn;
  return p.transactions;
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
  const has = (list_: Weekday[]) => list_.length === set.size && list_.every((d) => set.has(d));
  if (has(['sat', 'sun'])) return { sentence: p.weekends, label: p.labelWeekends };
  if (has(['mon', 'tue', 'wed', 'thu', 'fri'])) {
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
    return n.plural;
  }
  const metric: Metric = view.metric;
  if (metric === 'count') return p.count(n);
  if (metric === 'avg') return p.avg(n);
  if (metric === 'max') return p.max(n);
  return view.kind === 'total' ? p.total(n) : n.plural;
}

/** The trailing phrase of a list view: its order, or how many it keeps. */
function listTail(view: View, n: Noun, locale: Locale): string | null {
  if (view.kind !== 'list' || view.sort?.by === 'amount') return null;
  const p = P[locale];
  if (view.sort?.by === 'merchant') return p.byMerchantName(n);
  return view.sort?.dir === 'asc' ? p.oldest(view.limit, n) : p.newest(view.limit, n);
}

/** A period's phrase for sentences ("last month") and its control label ("Last month"). */
export function describePeriod(
  period: Period | undefined,
  locale: Locale,
  dataset: Pick<DescribeDataset, 'id'>,
): { phrase: string; label: string } {
  const intl = intlLocale(locale, dataset);
  return { phrase: periodPhrase(period, locale, intl), label: periodLabel(period, locale, intl) };
}

export function describeSpec(
  spec: QuerySpec,
  locale: Locale,
  dataset: DescribeDataset,
): SpecDescription {
  const p = P[locale];
  const intl = intlLocale(locale, dataset);
  const { filters, view } = spec;
  const n = noun(filters, locale, intl);
  const spending = n === p.spending;

  const included = names(filters.categories?.include, (id) => dataset.categoryName(id, locale));
  const excluded = names(filters.categories?.exclude, (id) => dataset.categoryName(id, locale));
  const merchantsIn = names(filters.merchants?.include, (id) => dataset.merchantName(id));
  const merchantsOut = names(filters.merchants?.exclude, (id) => dataset.merchantName(id));
  const accountNames = names(filters.accounts, (id) => dataset.accountName(id, locale));
  const money = (amount: number) => formatAmount(amount, locale, dataset);
  const { min, max } = filters.amount ?? {};
  const days = filters.weekdays?.length ? weekdayPhrases(filters.weekdays, locale, intl) : null;

  const parts: string[] = [head(view, n, locale)];
  if (included.length) parts.push(p.inCategories(spending, list(included, intl, 'conjunction')));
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
  parts.push(periodPhrase(filters.period, locale, intl));

  let sentence = parts.join(' ');
  if (view.kind === 'compare') {
    sentence += `, ${p.comparedWith(periodPhrase(view.with, locale, intl))}`;
    if (view.by !== undefined && view.by !== 'none') {
      sentence += `, ${p.by(p.breakdownBy[view.by])}`;
    }
  }
  const tail = listTail(view, n, locale);
  if (tail !== null) sentence += `, ${tail}`;

  const exceptLabel = (inc: string[], exc: string[]) => {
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
        return p.viewCompare(periodPhrase(view.with, locale, intl));
    }
  })();

  return {
    sentence: `${capitalize(sentence, intl)}.`,
    labels: {
      period: periodLabel(filters.period, locale, intl),
      direction:
        filters.direction === 'out'
          ? p.directionOut
          : filters.direction === 'in'
            ? p.directionIn
            : p.directionBoth,
      kinds: filters.kinds?.length ? filters.kinds.map((k) => p.kindLabel[k]).join(', ') : null,
      categories: exceptLabel(included, excluded),
      merchants: exceptLabel(merchantsIn, merchantsOut),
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
