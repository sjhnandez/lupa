import type { Locale } from '../core/format.ts';
import type { Filters, QuerySpec, View } from '../core/spec.ts';

import type { DatasetId } from './catalog/types.ts';

/**
 * The example questions (plan 4.7): twelve for each dataset in each language, with the query each one
 * should become by the interpretation rules. The ask bar offers them, the fake AI answers them, and the
 * recorded answers are theirs. docs/interpretation-rules.md works through them.
 */

export const EXAMPLE_IDS = [
  'restaurants-last-month',
  'biggest-purchases',
  'spending-by-category',
  'coffee-each-month',
  'rides-since-august',
  'compare-groceries',
  'streaming-this-year',
  'where-most',
  'refunds',
  'bars-on-weekends',
  'average-purchase',
  'all-but-rent',
] as const;
export type ExampleId = (typeof EXAMPLE_IDS)[number];

export type Example = {
  id: ExampleId;
  datasetId: DatasetId;
  locale: Locale;
  question: string;
  spec: QuerySpec;
};

/** Where the two people differ: the shops they go to, and what is a lot for a ride. */
const LOCAL = {
  us: { rides: ['us_uber'], ride: 20, shop: ['us_costco'] },
  co: { rides: ['co_uber', 'co_didi'], ride: 10_000, shop: ['co_exito'] },
} as const;

const QUESTIONS: Record<ExampleId, Record<Locale, string | Record<DatasetId, string>>> = {
  'restaurants-last-month': {
    en: 'How much did I spend on restaurants last month?',
    es: '¿Cuánto gasté en restaurantes el mes pasado?',
  },
  'biggest-purchases': {
    en: 'Show my biggest purchases this year, except rent',
    es: 'Mis compras más grandes este año, sin el arriendo',
  },
  'spending-by-category': {
    en: 'Spending by category this month',
    es: 'Gastos por categoría este mes',
  },
  'coffee-each-month': {
    en: 'How much do I spend on coffee each month?',
    es: '¿Cuánto gasto en café cada mes?',
  },
  'rides-since-august': {
    en: {
      us: 'Uber rides over $20 since August',
      co: 'Uber or DiDi rides over 10,000 pesos since August',
    },
    es: {
      us: 'Viajes en Uber de más de 20 dólares desde agosto',
      co: 'Viajes en Uber o DiDi de más de 10 mil desde agosto',
    },
  },
  'compare-groceries': {
    en: 'Compare groceries this month vs last month',
    es: 'Compara el mercado de este mes con el del mes pasado',
  },
  'streaming-this-year': {
    en: 'How much have I paid for streaming this year?',
    es: '¿Cuánto he pagado en streaming este año?',
  },
  'where-most': {
    en: 'Where do I spend the most?',
    es: '¿Dónde gasto más?',
  },
  refunds: {
    en: 'Refunds in the last 180 days',
    es: 'Reembolsos de los últimos 180 días',
  },
  'bars-on-weekends': {
    en: 'Bar spending on weekends this year',
    es: 'Gastos en bares los fines de semana este año',
  },
  'average-purchase': {
    en: { us: 'Average purchase at Costco', co: 'Average purchase at Éxito' },
    es: { us: 'Promedio de compra en Costco', co: 'Promedio de compra en el Éxito' },
  },
  'all-but-rent': {
    en: 'All my spending except rent last month, by category',
    es: 'Todos mis gastos menos el arriendo el mes pasado, por categoría',
  },
};

/** The 1st of the most recent August that has started. */
function lastAugust(today: string): string {
  const year = Number(today.slice(0, 4));
  return `${String(today.slice(5) >= '08-01' ? year : year - 1)}-08-01`;
}

function specFor(id: ExampleId, datasetId: DatasetId, today: string): [Filters, View] {
  const local = LOCAL[datasetId];
  const thisMonth = { type: 'relative', unit: 'month', offset: 0, toDate: true } as const;
  const lastMonth = { type: 'relative', unit: 'month', offset: -1 } as const;
  const thisYear = { type: 'relative', unit: 'year', offset: 0, toDate: true } as const;
  const total = { kind: 'total', metric: 'sum' } as const;
  const byCategory = { kind: 'breakdown', metric: 'sum', by: 'parent_category' } as const;

  switch (id) {
    case 'restaurants-last-month':
      return [
        { period: lastMonth, categories: { include: ['restaurants'] }, direction: 'out' },
        total,
      ];
    case 'biggest-purchases':
      return [
        { period: thisYear, categories: { exclude: ['rent'] }, kinds: ['purchase'] },
        { kind: 'list', sort: { by: 'amount', dir: 'desc' }, limit: 10 },
      ];
    case 'spending-by-category':
      return [{ period: thisMonth, direction: 'out' }, byCategory];
    case 'coffee-each-month':
      return [
        { categories: { include: ['coffee'] }, direction: 'out' },
        { kind: 'trend', metric: 'sum', bucket: 'month' },
      ];
    case 'rides-since-august':
      return [
        {
          period: { type: 'range', from: lastAugust(today) },
          merchants: { include: [...local.rides] },
          amount: { min: local.ride },
        },
        { kind: 'list' },
      ];
    case 'compare-groceries':
      return [
        { period: thisMonth, categories: { include: ['groceries'] } },
        { kind: 'compare', metric: 'sum', with: lastMonth },
      ];
    case 'streaming-this-year':
      return [
        { period: thisYear, categories: { include: ['streaming'] }, direction: 'out' },
        total,
      ];
    case 'where-most':
      return [
        { direction: 'out' },
        { kind: 'breakdown', metric: 'sum', by: 'merchant', sort: 'value_desc', limit: 10 },
      ];
    case 'refunds':
      return [{ period: { type: 'last_n_days', n: 180 }, kinds: ['refund'] }, { kind: 'list' }];
    case 'bars-on-weekends':
      return [
        {
          period: thisYear,
          categories: { include: ['bars'] },
          direction: 'out',
          weekdays: ['sat', 'sun'],
        },
        total,
      ];
    case 'average-purchase':
      return [
        { merchants: { include: [...local.shop] }, kinds: ['purchase'] },
        { kind: 'total', metric: 'avg' },
      ];
    case 'all-but-rent':
      return [
        { period: lastMonth, categories: { exclude: ['rent'] }, direction: 'out' },
        byCategory,
      ];
  }
}

/** The twelve examples of a dataset in a language, as they read on the dataset's date `today`. */
export function examples(datasetId: DatasetId, locale: Locale, today: string): Example[] {
  return EXAMPLE_IDS.map((id) => {
    const question = QUESTIONS[id][locale];
    const [filters, view] = specFor(id, datasetId, today);
    return {
      id,
      datasetId,
      locale,
      question: typeof question === 'string' ? question : question[datasetId],
      spec: { v: 1, filters, view },
    };
  });
}
