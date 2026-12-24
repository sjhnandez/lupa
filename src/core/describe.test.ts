import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { CATEGORIES, describeDataset, LONG_TAIL, CATALOGS } from '@/data/catalog';

import { querySpecArb } from '../../test/helpers/spec-arbitrary';

import { describePeriod, describeSpec } from './describe';
import { formatAmount, intlLocale } from './format';
import type { Kind, Period, QuerySpec, View } from './spec';

const us = describeDataset('us');
const co = describeDataset('co');

const thisMonth: Period = { type: 'relative', unit: 'month', offset: 0, toDate: true };
const lastMonth: Period = { type: 'relative', unit: 'month', offset: -1 };
const thisYear: Period = { type: 'relative', unit: 'year', offset: 0, toDate: true };

describe('describePeriod', () => {
  it.each<[string, Period | undefined, string, string, string, string]>([
    [
      'no period',
      undefined,
      'across all dates',
      'All dates',
      'en todas las fechas',
      'Todas las fechas',
    ],
    ['today', { type: 'relative', unit: 'day', offset: 0 }, 'today', 'Today', 'hoy', 'Hoy'],
    [
      'yesterday',
      { type: 'relative', unit: 'day', offset: -1 },
      'yesterday',
      'Yesterday',
      'ayer',
      'Ayer',
    ],
    [
      '3 days ago',
      { type: 'relative', unit: 'day', offset: -3 },
      '3 days ago',
      '3 days ago',
      'hace 3 días',
      'Hace 3 días',
    ],
    [
      'this week',
      { type: 'relative', unit: 'week', offset: 0, toDate: true },
      'this week',
      'This week',
      'esta semana',
      'Esta semana',
    ],
    [
      'last week',
      { type: 'relative', unit: 'week', offset: -1 },
      'last week',
      'Last week',
      'la semana pasada',
      'La semana pasada',
    ],
    ['this month', thisMonth, 'this month', 'This month', 'este mes', 'Este mes'],
    ['last month', lastMonth, 'last month', 'Last month', 'el mes pasado', 'El mes pasado'],
    [
      '2 months ago',
      { type: 'relative', unit: 'month', offset: -2 },
      '2 months ago',
      '2 months ago',
      'hace 2 meses',
      'Hace 2 meses',
    ],
    [
      'this quarter',
      { type: 'relative', unit: 'quarter', offset: 0 },
      'this quarter',
      'This quarter',
      'este trimestre',
      'Este trimestre',
    ],
    [
      'last quarter',
      { type: 'relative', unit: 'quarter', offset: -1 },
      'last quarter',
      'Last quarter',
      'el trimestre pasado',
      'El trimestre pasado',
    ],
    ['this year', thisYear, 'this year', 'This year', 'este año', 'Este año'],
    [
      'last year',
      { type: 'relative', unit: 'year', offset: -1 },
      'last year',
      'Last year',
      'el año pasado',
      'El año pasado',
    ],
    [
      'last 3 months',
      { type: 'relative', unit: 'month', offset: -2, span: 3, toDate: true },
      'in the last 3 months',
      'In the last 3 months',
      'en los últimos 3 meses',
      'En los últimos 3 meses',
    ],
    [
      'last 2 weeks',
      { type: 'relative', unit: 'week', offset: -1, span: 2 },
      'in the last 2 weeks',
      'In the last 2 weeks',
      'en las últimas 2 semanas',
      'En las últimas 2 semanas',
    ],
    [
      'a shifted span',
      { type: 'relative', unit: 'month', offset: -5, span: 3 },
      'from 5 months ago to 3 months ago',
      'From 5 months ago to 3 months ago',
      'de hace 5 meses a hace 3 meses',
      'De hace 5 meses a hace 3 meses',
    ],
    [
      'a span ending last month',
      { type: 'relative', unit: 'month', offset: -3, span: 3 },
      'from 3 months ago to last month',
      'From 3 months ago to last month',
      'de hace 3 meses al mes pasado',
      'De hace 3 meses al mes pasado',
    ],
    [
      'a span ending last week',
      { type: 'relative', unit: 'week', offset: -2, span: 2 },
      'from 2 weeks ago to last week',
      'From 2 weeks ago to last week',
      'de hace 2 semanas a la semana pasada',
      'De hace 2 semanas a la semana pasada',
    ],
    ['the past day', { type: 'last_n_days', n: 1 }, 'today', 'Today', 'hoy', 'Hoy'],
    [
      'the past 30 days',
      { type: 'last_n_days', n: 30 },
      'in the past 30 days',
      'In the past 30 days',
      'en los últimos 30 días',
      'En los últimos 30 días',
    ],
    [
      'since a date',
      { type: 'range', from: '2026-08-01' },
      'since August 1, 2026',
      'Since Aug 1, 2026',
      'desde el 1 de agosto de 2026',
      'Desde el 1 ago 2026',
    ],
    [
      'one day',
      { type: 'range', from: '2026-08-01', to: '2026-08-01' },
      'on August 1, 2026',
      'Aug 1, 2026',
      'el 1 de agosto de 2026',
      '1 ago 2026',
    ],
    [
      'a range in one year',
      { type: 'range', from: '2026-08-01', to: '2026-08-31' },
      'from August 1 to August 31, 2026',
      'Aug 1\u2009–\u200931, 2026',
      'del 1 de agosto al 31 de agosto de 2026',
      '1–31 de ago de 2026',
    ],
    [
      'a range across years',
      { type: 'range', from: '2025-12-15', to: '2026-01-10' },
      'from December 15, 2025 to January 10, 2026',
      'Dec 15, 2025\u2009–\u2009Jan 10, 2026',
      'del 15 de diciembre de 2025 al 10 de enero de 2026',
      '15 de dic de 2025\u2009–\u200910 de ene de 2026',
    ],
  ])('%s', (_, period, enPhrase, enLabel, esPhrase, esLabel) => {
    expect(describePeriod(period, 'en', us)).toMatchObject({ phrase: enPhrase, label: enLabel });
    expect(describePeriod(period, 'es', us)).toMatchObject({ phrase: esPhrase, label: esLabel });
  });

  it('names the months in Colombian labels too', () => {
    expect(describePeriod({ type: 'range', from: '2026-08-01' }, 'es', co).label).toBe(
      'Desde el 1 de ago de 2026',
    );
    expect(
      describePeriod({ type: 'range', from: '2025-12-15', to: '2026-01-10' }, 'es', co),
    ).toMatchObject({
      phrase: 'del 15 de diciembre de 2025 al 10 de enero de 2026',
      label: '15 de dic de 2025 al 10 de ene de 2026',
    });
  });
});

/** The plan's example questions (4.7) and a few more, as their specs. */
const SENTENCES: [string, 'us' | 'co', QuerySpec, string, string][] = [
  [
    '1. restaurants last month',
    'us',
    {
      v: 1,
      filters: { direction: 'out', categories: { include: ['restaurants'] }, period: lastMonth },
      view: { kind: 'total', metric: 'sum' },
    },
    'Total spending on Restaurants last month.',
    'Total de gastos en Restaurantes el mes pasado.',
  ],
  [
    '2. biggest purchases this year',
    'us',
    {
      v: 1,
      filters: { kinds: ['purchase'], period: thisYear },
      view: { kind: 'list', sort: { by: 'amount', dir: 'desc' }, limit: 10 },
    },
    'The 10 largest purchases this year.',
    'Las 10 compras más grandes este año.',
  ],
  [
    '3. spending by category this month',
    'co',
    {
      v: 1,
      filters: { direction: 'out', period: thisMonth },
      view: { kind: 'breakdown', metric: 'sum', by: 'parent_category' },
    },
    'Spending by category this month.',
    'Gastos por categoría este mes.',
  ],
  [
    '4. coffee each month',
    'co',
    {
      v: 1,
      filters: { direction: 'out', categories: { include: ['coffee'] } },
      view: { kind: 'trend', metric: 'sum', bucket: 'month' },
    },
    'Spending on Coffee by month across all dates.',
    'Gastos en Café por mes en todas las fechas.',
  ],
  [
    '5. rides over 20 mil since August',
    'co',
    {
      v: 1,
      filters: {
        merchants: { include: ['co_uber', 'co_didi'] },
        amount: { min: 20000 },
        period: { type: 'range', from: '2026-08-01' },
      },
      view: { kind: 'list' },
    },
    'Transactions at Uber or DiDi over COP\u00a020,000 since August 1, 2026, newest first.',
    'Movimientos en Uber o DiDi de más de $\u00a020.000 desde el 1 de agosto de 2026, primero los más recientes.',
  ],
  [
    '6. groceries this month vs last',
    'us',
    {
      v: 1,
      filters: { direction: 'out', categories: { include: ['groceries'] }, period: thisMonth },
      view: { kind: 'compare', metric: 'sum', with: lastMonth },
    },
    'Spending on Groceries this month, compared with last month.',
    'Gastos en Mercado este mes, frente al mes pasado.',
  ],
  [
    '9. refunds in the last 90 days',
    'us',
    {
      v: 1,
      filters: { kinds: ['refund'], period: { type: 'last_n_days', n: 90 } },
      view: { kind: 'list' },
    },
    'Refunds in the past 90 days, newest first.',
    'Reembolsos en los últimos 90 días, primero los más recientes.',
  ],
  [
    '10. bars on weekends this year',
    'co',
    {
      v: 1,
      filters: {
        direction: 'out',
        categories: { include: ['bars'] },
        weekdays: ['sat', 'sun'],
        period: thisYear,
      },
      view: { kind: 'total', metric: 'sum' },
    },
    'Total spending on Bars on weekends this year.',
    'Total de gastos en Bares los fines de semana este año.',
  ],
  [
    '11. average purchase at Costco',
    'us',
    {
      v: 1,
      filters: { kinds: ['purchase'], merchants: { include: ['us_costco'] } },
      view: { kind: 'total', metric: 'avg' },
    },
    'Average purchase at Costco across all dates.',
    'Promedio por compra en Costco en todas las fechas.',
  ],
  [
    '12. everything except rent last month, by category',
    'co',
    {
      v: 1,
      filters: { direction: 'out', categories: { exclude: ['rent'] }, period: lastMonth },
      view: { kind: 'breakdown', metric: 'sum', by: 'parent_category' },
    },
    'Spending excluding Rent by category last month.',
    'Gastos excepto Arriendo por categoría el mes pasado.',
  ],
  [
    'an account, an amount range, text and oldest first',
    'co',
    {
      v: 1,
      filters: {
        accounts: ['co_credit'],
        amount: { min: 50000, max: 200000 },
        text: 'uber',
        period: { type: 'range', from: '2025-12-15', to: '2026-01-10' },
      },
      view: { kind: 'list', sort: { by: 'date', dir: 'asc' }, limit: 20 },
    },
    'Transactions using Credit card between COP\u00a050,000 and COP\u00a0200,000 with “uber” in the description from December 15, 2025 to January 10, 2026, the first 20.',
    'Movimientos con Tarjeta de crédito de entre $\u00a050.000 y $\u00a0200.000 con “uber” en la descripción del 15 de diciembre de 2025 al 10 de enero de 2026, los 20 primeros.',
  ],
  [
    'smallest purchases on some weekdays',
    'us',
    {
      v: 1,
      filters: {
        kinds: ['purchase'],
        weekdays: ['fri', 'mon'],
        period: { type: 'relative', unit: 'week', offset: -2, span: 3, toDate: true },
      },
      view: { kind: 'list', sort: { by: 'amount', dir: 'asc' }, limit: 5 },
    },
    'The 5 smallest purchases on Mondays and Fridays in the last 3 weeks.',
    'Las 5 compras más pequeñas los lunes y viernes en las últimas 3 semanas.',
  ],
  [
    'money in on weekdays, by merchant name, under an amount',
    'us',
    {
      v: 1,
      filters: {
        direction: 'in',
        weekdays: ['mon', 'tue', 'wed', 'thu', 'fri'],
        amount: { max: 12.5 },
      },
      view: { kind: 'list', sort: { by: 'merchant', dir: 'asc' } },
    },
    'Payments received under $12.50 on weekdays across all dates, by merchant name.',
    'Entradas de dinero de menos de $12.50 entre semana en todas las fechas, ordenadas por comercio.',
  ],
  [
    'counts, maxima and other kinds',
    'us',
    {
      v: 1,
      filters: { kinds: ['fee', 'interest'], merchants: { exclude: ['us_monthly_fee'] } },
      view: { kind: 'total', metric: 'count' },
    },
    'Number of fees and interest payments except at Monthly service fee across all dates.',
    'Número de comisiones e intereses excepto en Monthly service fee en todas las fechas.',
  ],
  [
    'the largest transfer, with transfers included',
    'co',
    {
      v: 1,
      filters: { kinds: ['transfer'], includeTransfers: true, period: lastMonth },
      view: { kind: 'total', metric: 'max' },
    },
    'Largest transfer last month.',
    'Transferencia más grande el mes pasado.',
  ],
  [
    'transfers included in a trend by week',
    'co',
    {
      v: 1,
      filters: { includeTransfers: true, categories: { include: ['housing'], exclude: ['rent'] } },
      view: { kind: 'trend', metric: 'count', bucket: 'week' },
    },
    'Number of transactions in Housing excluding Rent including transfers by week across all dates.',
    'Número de movimientos en Vivienda excepto Arriendo incluidas las transferencias por semana en todas las fechas.',
  ],
  [
    'a grouped comparison with an average',
    'us',
    {
      v: 1,
      filters: { kinds: ['income'], period: thisYear },
      view: {
        kind: 'compare',
        metric: 'avg',
        with: { type: 'relative', unit: 'year', offset: -1 },
        by: 'merchant',
        limit: 5,
      },
    },
    'Average income payment this year, compared with last year, by merchant, the 5 biggest changes.',
    'Promedio por ingreso este año, frente al año pasado, por comercio, los 5 mayores cambios.',
  ],
  [
    'a comparison with a week, by none',
    'co',
    {
      v: 1,
      filters: { kinds: ['refund'], period: { type: 'relative', unit: 'week', offset: 0 } },
      view: {
        kind: 'compare',
        metric: 'sum',
        with: { type: 'relative', unit: 'week', offset: -1 },
        by: 'none',
      },
    },
    'Refunds this week, compared with last week.',
    'Reembolsos esta semana, frente a la semana pasada.',
  ],
  [
    'a breakdown by every other dimension',
    'us',
    {
      v: 1,
      filters: { direction: 'out' },
      view: { kind: 'breakdown', metric: 'sum', by: 'weekday' },
    },
    'Spending by day of the week across all dates, in weekday order.',
    'Gastos por día de la semana en todas las fechas, en el orden de la semana.',
  ],
  [
    'transactions newest first, limited',
    'us',
    {
      v: 1,
      filters: { accounts: ['us_checking', 'us_savings'] },
      view: { kind: 'list', sort: { by: 'date', dir: 'desc' }, limit: 50 },
    },
    'Transactions using Checking or Savings across all dates, the latest 50.',
    'Movimientos con Cuenta corriente o Ahorros en todas las fechas, los 50 más recientes.',
  ],
  [
    'feminine nouns in Spanish lists',
    'us',
    {
      v: 1,
      filters: { kinds: ['purchase'] },
      view: { kind: 'list', sort: { by: 'date', dir: 'asc' } },
    },
    'Purchases across all dates, oldest first.',
    'Compras en todas las fechas, primero las más antiguas.',
  ],
  [
    'largest without a limit, and in Spanish feminine',
    'us',
    {
      v: 1,
      filters: { kinds: ['fee'] },
      view: { kind: 'list', sort: { by: 'amount', dir: 'desc' } },
    },
    'Largest fees across all dates.',
    'Comisiones más grandes en todas las fechas.',
  ],
  [
    'smallest without a limit',
    'co',
    {
      v: 1,
      filters: { direction: 'out' },
      view: { kind: 'list', sort: { by: 'amount', dir: 'asc' } },
    },
    'Smallest expenses across all dates.',
    'Gastos más pequeños en todas las fechas.',
  ],
  [
    'newest first, limited, feminine',
    'co',
    { v: 1, filters: { kinds: ['purchase'] }, view: { kind: 'list', limit: 3 } },
    'Purchases across all dates, the latest 3.',
    'Compras en todas las fechas, las 3 más recientes.',
  ],
  [
    'oldest first, limited, feminine',
    'co',
    {
      v: 1,
      filters: { kinds: ['transfer'] },
      view: { kind: 'list', sort: { by: 'date', dir: 'asc' }, limit: 4 },
    },
    'Transfers across all dates, the first 4.',
    'Transferencias en todas las fechas, las 4 primeras.',
  ],
  [
    'smallest limited, masculine',
    'us',
    {
      v: 1,
      filters: { kinds: ['refund'] },
      view: { kind: 'list', sort: { by: 'amount', dir: 'asc' }, limit: 2 },
    },
    'The 2 smallest refunds across all dates.',
    'Los 2 reembolsos más pequeños en todas las fechas.',
  ],
  [
    'by merchant name, masculine',
    'us',
    { v: 1, filters: {}, view: { kind: 'list', sort: { by: 'merchant', dir: 'asc' } } },
    'Transactions across all dates, by merchant name.',
    'Movimientos en todas las fechas, ordenados por comercio.',
  ],
];

describe('describeSpec: sentences (plan 4.5)', () => {
  it.each(SENTENCES)('%s', (_, datasetId, spec, en, es) => {
    const dataset = describeDataset(datasetId);
    expect(describeSpec(spec, 'en', dataset).sentence).toBe(en);
    expect(describeSpec(spec, 'es', dataset).sentence).toBe(es);
  });

  it('picks the English preposition for categories by what is counted', () => {
    const total = (filters: QuerySpec['filters']) =>
      describeSpec({ v: 1, filters, view: { kind: 'total', metric: 'sum' } }, 'en', us).sentence;
    expect(total({ direction: 'out', categories: { include: ['coffee'] } })).toMatch(
      /^Total spending on Coffee /,
    );
    expect(total({ direction: 'in', categories: { include: ['salary'] } })).toMatch(
      /^Total money in from Salary /,
    );
    expect(total({ kinds: ['purchase'], categories: { include: ['coffee'] } })).toMatch(
      /^Total purchases in Coffee /,
    );
  });

  it('falls back to the id when a name is missing', () => {
    const spec: QuerySpec = {
      v: 1,
      filters: {
        merchants: { include: ['us_gone'] },
        categories: { include: ['nope'] },
        accounts: ['us_x'],
      },
      view: { kind: 'list' },
    };
    expect(describeSpec(spec, 'en', us).sentence).toBe(
      'Transactions in nope at us_gone using us_x across all dates, newest first.',
    );
  });

  it('names long-tail merchants too', () => {
    const [tail] = LONG_TAIL.co;
    const spec: QuerySpec = {
      v: 1,
      filters: { merchants: { include: [tail?.id ?? ''] } },
      view: { kind: 'list' },
    };
    expect(describeSpec(spec, 'es', co).sentence).toContain(`en ${tail?.name ?? '?'} `);
  });

  it('describes any valid spec in both languages as one capitalized sentence', async () => {
    const arb = querySpecArb({
      categories: CATEGORIES.map((c) => c.id),
      merchants: CATALOGS.co.merchants.map((m) => m.id),
      accounts: CATALOGS.co.accounts.map((a) => a.id),
    });
    await fc.assert(
      fc.property(arb, fc.constantFrom('en' as const, 'es' as const), (spec, locale) => {
        const { sentence, labels } = describeSpec(spec, locale, co);
        expect(sentence).toMatch(/^\p{Lu}.*\.$/su);
        // The quoted text filter is the user's own; check the words around it.
        expect(sentence.replace(/“[^”]*”/g, '“…”')).not.toMatch(/ {2}|undefined|null|NaN/);
        // One of something is never "the 1 largest" or "los 1 mayores".
        expect(sentence).not.toMatch(/\b(the|los|las)( (top|bottom|first|latest))? 1\b/);
        expect(labels.period.length).toBeGreaterThan(0);
        expect(labels.view.length).toBeGreaterThan(0);
      }),
      { numRuns: 300 },
    );
  });
});

describe('describeSpec: review cases', () => {
  const sentence = (spec: QuerySpec, locale: 'en' | 'es', dataset = us) =>
    describeSpec(spec, locale, dataset).sentence;
  const spending = (view: QuerySpec['view']): QuerySpec => ({
    v: 1,
    filters: { direction: 'out', period: thisMonth },
    view,
  });

  it.each<[string, Period, string, string]>([
    [
      'the past 30 days',
      { type: 'last_n_days', n: 30 },
      'compared with the past 30 days',
      'frente a los últimos 30 días',
    ],
    [
      'a range',
      { type: 'range', from: '2026-08-01', to: '2026-08-31' },
      'compared with the period from August 1 to August 31, 2026',
      'frente al periodo del 1 de agosto al 31 de agosto de 2026',
    ],
    [
      'an open range',
      { type: 'range', from: '2026-08-01' },
      'compared with the period since August 1, 2026',
      'frente al periodo desde el 1 de agosto de 2026',
    ],
    [
      'one day',
      { type: 'range', from: '2026-08-01', to: '2026-08-01' },
      'compared with August 1, 2026',
      'frente al 1 de agosto de 2026',
    ],
    [
      'a shifted span',
      { type: 'relative', unit: 'month', offset: -5, span: 3 },
      'compared with the period from 5 months ago to 3 months ago',
      'frente al periodo de hace 5 meses a hace 3 meses',
    ],
    [
      'the last 3 weeks',
      { type: 'relative', unit: 'week', offset: -2, span: 3 },
      'compared with the last 3 weeks',
      'frente a las últimas 3 semanas',
    ],
    ['today', { type: 'last_n_days', n: 1 }, 'compared with today', 'frente a hoy'],
  ])('compares with %s as a noun phrase', (_, period, en, es) => {
    const spec = spending({ kind: 'compare', metric: 'sum', with: period });
    expect(sentence(spec, 'en')).toBe(`Spending this month, ${en}.`);
    expect(sentence(spec, 'es')).toBe(`Gastos este mes, ${es}.`);
    expect(describeSpec(spec, 'en', us).labels.view).toBe(
      `Compare with ${en.replace('compared with ', '')}`,
    );
    expect(describeSpec(spec, 'es', us).labels.view).toBe(
      `Comparar con ${describePeriod(period, 'es', us).noun}`,
    );
  });

  it('agrees in Spanish with a list of kinds: feminine only when every noun is', () => {
    const largest: QuerySpec = {
      v: 1,
      filters: { kinds: ['purchase', 'fee'] },
      view: { kind: 'list', sort: { by: 'amount', dir: 'desc' }, limit: 10 },
    };
    expect(sentence(largest, 'en')).toBe('The 10 largest purchases and fees across all dates.');
    expect(sentence(largest, 'es')).toBe(
      'Las 10 compras y comisiones más grandes en todas las fechas.',
    );
    const mixed: QuerySpec = {
      v: 1,
      filters: { kinds: ['purchase', 'refund'] },
      view: { kind: 'list', sort: { by: 'amount', dir: 'asc' } },
    };
    expect(sentence(mixed, 'en')).toBe('Smallest purchases and refunds across all dates.');
    expect(sentence(mixed, 'es')).toBe('Compras y reembolsos más pequeños en todas las fechas.');
  });

  it('names one of a kind, and puts the oldest first', () => {
    const of = (kind: 'fee' | 'interest' | 'refund', view: View): QuerySpec => ({
      v: 1,
      filters: { kinds: [kind] },
      view,
    });
    const average = of('interest', { kind: 'total', metric: 'avg' });
    expect(sentence(average, 'en')).toBe('Average interest payment across all dates.');
    expect(sentence(average, 'es')).toBe('Promedio por pago de intereses en todas las fechas.');
    const fee = of('fee', { kind: 'total', metric: 'avg' });
    expect(sentence(fee, 'en')).toBe('Average fee across all dates.');
    const largest = of('refund', { kind: 'total', metric: 'max' });
    expect(sentence(largest, 'es')).toBe('Reembolso más grande en todas las fechas.');
    const oldest = of('refund', { kind: 'list', sort: { by: 'date', dir: 'asc' } });
    expect(sentence(oldest, 'es')).toBe(
      'Reembolsos en todas las fechas, primero los más antiguos.',
    );
  });

  it('labels every metric', () => {
    const label = (metric: 'sum' | 'count' | 'avg' | 'max', locale: 'en' | 'es') =>
      describeSpec({ v: 1, filters: {}, view: { kind: 'total', metric } }, locale, us).labels
        .metric;
    const metrics = ['sum', 'count', 'avg', 'max'] as const;
    expect(metrics.map((metric) => label(metric, 'en'))).toEqual([
      'Sum',
      'Count',
      'Average',
      'Largest',
    ]);
    expect(metrics.map((metric) => label(metric, 'es'))).toEqual([
      'Suma',
      'Cantidad',
      'Promedio',
      'Máximo',
    ]);
  });

  it('says the order and size of a list sorted by merchant', () => {
    const desc: QuerySpec = {
      v: 1,
      filters: { kinds: ['purchase'] },
      view: { kind: 'list', sort: { by: 'merchant', dir: 'desc' }, limit: 5 },
    };
    expect(sentence(desc, 'en')).toBe(
      'Purchases across all dates, by merchant name, Z to A, the first 5.',
    );
    expect(sentence(desc, 'es')).toBe(
      'Compras en todas las fechas, ordenadas por comercio, de la Z a la A, las 5 primeras.',
    );
    const asc: QuerySpec = {
      v: 1,
      filters: {},
      view: { kind: 'list', sort: { by: 'merchant', dir: 'asc' }, limit: 5 },
    };
    expect(sentence(asc, 'en')).toBe(
      'Transactions across all dates, by merchant name, the first 5.',
    );
    expect(sentence(asc, 'es')).toBe(
      'Movimientos en todas las fechas, ordenados por comercio, los 5 primeros.',
    );
  });

  it.each<['value_desc' | 'value_asc' | 'label', number | undefined, string | null, string | null]>(
    [
      ['value_desc', undefined, null, null],
      ['value_asc', undefined, 'smallest first', 'de menor a mayor'],
      ['label', undefined, 'in alphabetical order', 'en orden alfabético'],
      ['value_desc', 3, 'the top 3', 'los 3 mayores'],
      ['value_asc', 3, 'the bottom 3', 'los 3 menores'],
      ['label', 3, 'the first 3 by name', 'los 3 primeros por nombre'],
      ['value_desc', 1, 'the top one', 'el mayor'],
      ['value_asc', 1, 'the bottom one', 'el menor'],
      ['label', 1, 'the first one by name', 'el primero por nombre'],
    ],
  )('says a breakdown sorted %s with limit %s', (sort, limit, en, es) => {
    const spec: QuerySpec = {
      v: 1,
      filters: { direction: 'out' },
      view: {
        kind: 'breakdown',
        metric: 'sum',
        by: 'merchant',
        sort,
        ...(limit === undefined ? {} : { limit }),
      },
    };
    expect(sentence(spec, 'en')).toBe(
      `Spending by merchant across all dates${en === null ? '' : `, ${en}`}.`,
    );
    expect(sentence(spec, 'es')).toBe(
      `Gastos por comercio en todas las fechas${es === null ? '' : `, ${es}`}.`,
    );
  });

  it('says weekdays run in the order of the week, not the alphabet', () => {
    const week = (limit?: number): QuerySpec => ({
      v: 1,
      filters: { direction: 'out' },
      view: {
        kind: 'breakdown',
        metric: 'sum',
        by: 'weekday',
        sort: 'label',
        ...(limit === undefined ? {} : { limit }),
      },
    });
    expect(sentence(week(), 'en')).toBe(
      'Spending by day of the week across all dates, in weekday order.',
    );
    expect(sentence(week(), 'es')).toBe(
      'Gastos por día de la semana en todas las fechas, en el orden de la semana.',
    );
    const largest = { ...week(3).view, sort: 'value_desc' } as View;
    expect(sentence({ ...week(3), view: largest }, 'en')).toMatch(/, the top 3\.$/);
    expect(sentence(week(3), 'en')).toMatch(/, in weekday order, the first 3\.$/);
    expect(sentence(week(3), 'es')).toMatch(/, en el orden de la semana, los 3 primeros\.$/);
    expect(sentence(week(1), 'en')).toMatch(/, in weekday order, the first one\.$/);
    expect(sentence(week(1), 'es')).toMatch(/, en el orden de la semana, el primero\.$/);
  });

  describe('with a limit of 1, says it in the singular', () => {
    type List = Extract<View, { kind: 'list' }>;
    const one = (kinds: Kind[], sort: List['sort']): QuerySpec => ({
      v: 1,
      filters: { kinds },
      view: { kind: 'list', limit: 1, ...(sort && { sort }) },
    });
    const largest = { by: 'amount', dir: 'desc' } as const;
    const smallest = { by: 'amount', dir: 'asc' } as const;
    const byName = { by: 'merchant', dir: 'asc' } as const;

    it.each<[string, QuerySpec, string, string]>([
      [
        'the biggest expense',
        spending({ kind: 'list', sort: largest, limit: 1 }),
        'The largest expense this month.',
        'El gasto más grande este mes.',
      ],
      [
        'largest, feminine',
        one(['purchase'], largest),
        'The largest purchase across all dates.',
        'La compra más grande en todas las fechas.',
      ],
      [
        'largest, of a mass noun',
        one(['income'], largest),
        'The largest income payment across all dates.',
        'El ingreso más grande en todas las fechas.',
      ],
      [
        'largest, of kinds of both genders',
        one(['purchase', 'refund'], largest),
        'The largest purchase or refund across all dates.',
        'La compra o el reembolso más grande en todas las fechas.',
      ],
      [
        'smallest, masculine',
        one(['refund'], smallest),
        'The smallest refund across all dates.',
        'El reembolso más pequeño en todas las fechas.',
      ],
      [
        'smallest, of two feminine kinds',
        one(['purchase', 'fee'], smallest),
        'The smallest purchase or fee across all dates.',
        'La compra o la comisión más pequeña en todas las fechas.',
      ],
      [
        'newest, masculine',
        one(['refund'], undefined),
        'Refunds across all dates, the latest one.',
        'Reembolsos en todas las fechas, el más reciente.',
      ],
      [
        'newest, feminine',
        one(['purchase'], { by: 'date', dir: 'desc' }),
        'Purchases across all dates, the latest one.',
        'Compras en todas las fechas, la más reciente.',
      ],
      [
        'oldest, feminine',
        one(['purchase'], { by: 'date', dir: 'asc' }),
        'Purchases across all dates, the first one.',
        'Compras en todas las fechas, la primera.',
      ],
      [
        'by merchant name, masculine',
        one(['refund'], byName),
        'Refunds across all dates, by merchant name, the first one.',
        'Reembolsos en todas las fechas, ordenados por comercio, el primero.',
      ],
    ])('%s', (_name, spec, en, es) => {
      expect(sentence(spec, 'en')).toBe(en);
      expect(sentence(spec, 'es')).toBe(es);
    });
  });

  it('says a limited, grouped comparison keeps the biggest changes', () => {
    const top = (limit: number) =>
      spending({ kind: 'compare', metric: 'sum', with: lastMonth, by: 'merchant', limit });
    expect(sentence(top(1), 'en')).toMatch(/, by merchant, the biggest change\.$/);
    expect(sentence(top(1), 'es')).toMatch(/, por comercio, el mayor cambio\.$/);
    expect(sentence(top(4), 'en')).toMatch(/, by merchant, the 4 biggest changes\.$/);
  });

  it('ends a span of days with yesterday', () => {
    const spec: QuerySpec = {
      v: 1,
      filters: { period: { type: 'relative', unit: 'day', offset: -3, span: 3 } },
      view: { kind: 'total', metric: 'count' },
    };
    expect(sentence(spec, 'en')).toBe('Number of transactions from 3 days ago to yesterday.');
    expect(sentence(spec, 'es')).toBe('Número de movimientos de hace 3 días a ayer.');
  });

  it('counts with countable nouns in English', () => {
    const count: QuerySpec = {
      v: 1,
      filters: { direction: 'out', merchants: { include: ['us_starbucks'] } },
      view: { kind: 'total', metric: 'count' },
    };
    expect(sentence(count, 'en')).toBe('Number of expenses at Starbucks across all dates.');
    expect(sentence(count, 'es')).toBe('Número de gastos en Starbucks en todas las fechas.');
    const largest: QuerySpec = {
      v: 1,
      filters: { kinds: ['income'] },
      view: { kind: 'list', sort: { by: 'amount', dir: 'desc' }, limit: 5 },
    };
    expect(sentence(largest, 'en')).toBe('The 5 largest income payments across all dates.');
    expect(sentence(largest, 'es')).toBe('Los 5 ingresos más grandes en todas las fechas.');
  });

  it('gives every period a noun form', () => {
    expect(describePeriod(undefined, 'en', us).noun).toBe('all dates');
    expect(describePeriod(undefined, 'es', us).noun).toBe('todas las fechas');
    expect(describePeriod(lastMonth, 'es', us).noun).toBe('el mes pasado');
  });
});

describe('describeSpec: control labels', () => {
  it('labels every filter that is set', () => {
    const spec: QuerySpec = {
      v: 1,
      filters: {
        period: lastMonth,
        direction: 'out',
        kinds: ['purchase', 'fee'],
        categories: { include: ['groceries', 'coffee'], exclude: ['bars'] },
        merchants: { exclude: ['co_exito'] },
        accounts: ['co_credit'],
        amount: { min: 20000, max: 100000 },
        weekdays: ['sat', 'sun'],
        text: 'tienda',
      },
      view: { kind: 'breakdown', metric: 'avg', by: 'merchant' },
    };
    expect(describeSpec(spec, 'en', co).labels).toEqual({
      period: 'Last month',
      direction: 'Money out',
      kinds: 'Purchases, Fees',
      categories: 'Groceries, Coffee, except Bars',
      merchants: 'Except Éxito',
      accounts: 'Credit card',
      amount: 'COP\u00a020,000–COP\u00a0100,000',
      weekdays: 'Weekends',
      text: '“tienda”',
      view: 'Breakdown by merchant',
      metric: 'Average',
    });
    expect(describeSpec(spec, 'es', co).labels).toEqual({
      period: 'El mes pasado',
      direction: 'Salidas',
      kinds: 'Compras, Comisiones',
      categories: 'Mercado, Café, excepto Bares',
      merchants: 'Excepto Éxito',
      accounts: 'Tarjeta de crédito',
      amount: '$\u00a020.000–$\u00a0100.000',
      weekdays: 'Fines de semana',
      text: '“tienda”',
      view: 'Desglose por comercio',
      metric: 'Promedio',
    });
  });

  it('labels an empty spec, and every view kind', () => {
    const labels = (view: QuerySpec['view'], locale: 'en' | 'es' = 'en') =>
      describeSpec({ v: 1, filters: {}, view }, locale, us).labels;
    expect(labels({ kind: 'list' })).toEqual({
      period: 'All dates',
      direction: 'In and out',
      kinds: null,
      categories: null,
      merchants: null,
      accounts: null,
      amount: null,
      weekdays: null,
      text: null,
      view: 'Transactions',
      metric: null,
    });
    expect(labels({ kind: 'list' }, 'es')).toMatchObject({
      period: 'Todas las fechas',
      direction: 'Entradas y salidas',
      view: 'Movimientos',
    });
    expect(labels({ kind: 'total', metric: 'sum' })).toMatchObject({
      view: 'Total',
      metric: 'Sum',
    });
    expect(labels({ kind: 'total', metric: 'count' }, 'es')).toMatchObject({
      view: 'Total',
      metric: 'Cantidad',
    });
    expect(labels({ kind: 'total', metric: 'max' })).toMatchObject({ metric: 'Largest' });
    expect(labels({ kind: 'total', metric: 'max' }, 'es')).toMatchObject({ metric: 'Máximo' });
    expect(labels({ kind: 'trend', metric: 'sum', bucket: 'day' })).toMatchObject({
      view: 'Trend by day',
    });
    expect(labels({ kind: 'trend', metric: 'sum', bucket: 'week' }, 'es')).toMatchObject({
      view: 'Tendencia por semana',
    });
    expect(labels({ kind: 'breakdown', metric: 'sum', by: 'category' }, 'es')).toMatchObject({
      view: 'Desglose por subcategoría',
    });
    expect(labels({ kind: 'breakdown', metric: 'sum', by: 'account' })).toMatchObject({
      view: 'Breakdown by account',
    });
    expect(labels({ kind: 'compare', metric: 'sum', with: lastMonth })).toMatchObject({
      view: 'Compare with last month',
    });
    expect(labels({ kind: 'compare', metric: 'sum', with: lastMonth }, 'es')).toMatchObject({
      view: 'Comparar con el mes pasado',
    });
  });

  it('labels amounts, directions and odd weekdays', () => {
    const labels = (filters: QuerySpec['filters'], locale: 'en' | 'es' = 'en') =>
      describeSpec({ v: 1, filters, view: { kind: 'list' } }, locale, us).labels;
    expect(labels({ amount: { min: 25 } }).amount).toBe('Over $25');
    expect(labels({ amount: { min: 25 } }, 'es').amount).toBe('Más de $25');
    expect(labels({ amount: { max: 9.99 } }).amount).toBe('Under $9.99');
    expect(labels({ amount: { max: 9.99 } }, 'es').amount).toBe('Menos de $9.99');
    expect(labels({ direction: 'in' }).direction).toBe('Money in');
    expect(labels({ direction: 'in' }, 'es').direction).toBe('Entradas');
    expect(labels({ weekdays: ['mon', 'tue', 'wed', 'thu', 'fri'] }).weekdays).toBe('Weekdays');
    expect(labels({ weekdays: ['mon', 'tue', 'wed', 'thu', 'fri'] }, 'es').weekdays).toBe(
      'Entre semana',
    );
    expect(labels({ weekdays: ['sun', 'wed', 'tue', 'thu', 'sat'] }).weekdays).toBe(
      'Tue, Wed, Thu, Sat, Sun',
    );
    expect(labels({ weekdays: ['sun', 'wed', 'tue', 'thu', 'sat'] }, 'es').weekdays).toBe(
      'mar, mié, jue, sáb, dom',
    );
    expect(labels({ weekdays: ['mon', 'fri'] }).weekdays).toBe('Mon, Fri');
    expect(labels({ weekdays: ['mon', 'fri'] }, 'es').weekdays).toBe('lun, vie');
    expect(labels({ categories: { exclude: ['rent'] } }).categories).toBe('Except Rent');
    expect(labels({ categories: { exclude: ['rent', 'gym'] } }).categories).toBe(
      'Except Rent, Gym',
    );
    expect(labels({ categories: { include: ['rent', 'gym'] } }).categories).toBe('Rent, Gym');
    expect(labels({ accounts: ['us_checking', 'us_credit'] }).accounts).toBe(
      'Checking, Credit card',
    );
    expect(labels({ kinds: ['income', 'refund', 'transfer', 'interest'] }, 'es').kinds).toBe(
      'Ingresos, Reembolsos, Transferencias, Intereses',
    );
    expect(labels({ kinds: ['income', 'refund', 'transfer', 'interest'] }).kinds).toBe(
      'Income, Refunds, Transfers, Interest',
    );
  });
});

describe('formatting', () => {
  it('picks the Intl locale per language and dataset (plan 6.1)', () => {
    expect(intlLocale('en', us)).toBe('en-US');
    expect(intlLocale('es', us)).toBe('es-US');
    expect(intlLocale('en', co)).toBe('en-US');
    expect(intlLocale('es', co)).toBe('es-CO');
  });

  it('writes every decimal an amount has, cents in USD, and names COP in English', () => {
    expect(formatAmount(25, 'en', us)).toBe('$25');
    expect(formatAmount(25.5, 'en', us)).toBe('$25.50');
    expect(formatAmount(1200000, 'es', co)).toBe('$\u00a01.200.000');
    expect(formatAmount(1200000.75, 'en', co)).toBe('COP\u00a01,200,000.75');
    expect(formatAmount(9.999, 'en', us)).toBe('$9.999');
    expect(formatAmount(20000, 'en', co)).toBe('COP\u00a020,000');
  });
});
