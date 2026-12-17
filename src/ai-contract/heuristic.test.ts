import { describe, expect, it } from 'vitest';

import type { Filters, View } from '@/core/spec';
import { catalogContext } from '@/server/catalog-context';

import { guess } from './heuristic';

const context = catalogContext('us', 'en', '2026-11-18');
const month = (offset: number) => ({ type: 'relative', unit: 'month', offset }) as const;
const thisMonth = { ...month(0), toDate: true };
const sum: View = { kind: 'total', metric: 'sum' };

describe('guess', () => {
  it.each<[string, Filters, View]>([
    [
      'How much did I spend on coffee this month?',
      { period: thisMonth, categories: { include: ['coffee'] }, direction: 'out' },
      sum,
    ],
    [
      '¿Cuánto gasté en café el mes pasado?',
      { period: month(-1), categories: { include: ['coffee'] }, direction: 'out' },
      sum,
    ],
    [
      'Gastos por categoría este año',
      { period: { type: 'relative', unit: 'year', offset: 0, toDate: true }, direction: 'out' },
      { kind: 'breakdown', metric: 'sum', by: 'parent_category' },
    ],
    [
      'Housing by category',
      { categories: { include: ['housing'] } },
      { kind: 'breakdown', metric: 'sum', by: 'category' },
    ],
    [
      'Top 5 purchases in the last 90 days',
      { period: { type: 'last_n_days', n: 90 }, kinds: ['purchase'] },
      { kind: 'list', sort: { by: 'amount', dir: 'desc' }, limit: 5 },
    ],
    [
      'Las 3 compras más grandes de los últimos 2 meses',
      { period: { ...month(-1), span: 2, toDate: true }, kinds: ['purchase'] },
      { kind: 'list', sort: { by: 'amount', dir: 'desc' }, limit: 3 },
    ],
    [
      'How many groceries last year?',
      {
        period: { type: 'relative', unit: 'year', offset: -1 },
        categories: { include: ['groceries'] },
      },
      { kind: 'total', metric: 'count' },
    ],
    [
      'Promedio en restaurantes esta semana',
      {
        period: { type: 'relative', unit: 'week', offset: 0, toDate: true },
        categories: { include: ['restaurants'] },
      },
      { kind: 'total', metric: 'avg' },
    ],
    [
      'How much did I spend on clothing?',
      { categories: { include: ['clothing'] }, direction: 'out' },
      sum,
    ],
    [
      'Everything except rent and coffee this month',
      { period: thisMonth, categories: { exclude: ['coffee', 'rent'] } },
      { kind: 'list' },
    ],
    [
      'Gastos en vivienda sin el arriendo, por categoría',
      { categories: { include: ['housing'], exclude: ['rent'] }, direction: 'out' },
      { kind: 'breakdown', metric: 'sum', by: 'category' },
    ],
    [
      'Café de menos de 20 mil este mes',
      { period: thisMonth, categories: { include: ['coffee'] } },
      { kind: 'list' },
    ],
    ['Show my streaming', { categories: { include: ['streaming'] } }, { kind: 'list' }],
  ])('reads %s', (question, filters, view) => {
    expect(guess(question, context)).toEqual({ v: 1, filters, view });
  });

  it('keeps a parent and not its children too', () => {
    const spec = guess('Housing and rent this month', context);
    expect(spec?.filters.categories).toEqual({ include: ['housing'] });
  });

  it.each(['What is the capital of France?', 'Hello', 'Pay my credit card', '¿Qué tal?'])(
    'recognizes nothing in %s',
    (question) => {
      expect(guess(question, context)).toBeNull();
    },
  );

  it('stays within what a spec can hold', () => {
    expect(guess('Top 999 this month', context)?.view).toMatchObject({ limit: 100 });
    expect(guess('Coffee in the last 900 days', context)?.filters).not.toHaveProperty('period');
    expect(guess('Coffee in the last 0 days', context)?.filters).not.toHaveProperty('period');
  });
});
