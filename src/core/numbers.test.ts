import { describe, expect, it } from 'vitest';

import type { Fact, FactKind, Facts } from './facts';
import { checkNumbers, parseLocaleNumber } from './numbers';

const fact = (kind: FactKind, raw: number, formatted: string, rounded = formatted): Fact => ({
  label: 'x',
  kind,
  raw,
  formatted,
  rounded,
});

const EN: Facts = {
  locale: 'en',
  currency: 'USD',
  question: '',
  main: null,
  numbers: [
    fact('money', 123450, '$1,234.50', '$1,235'),
    fact('money', 2_000_000, '$20,000.00', '$20,000'),
    fact('money', 500, '$5.00', '$5'),
    fact('money', -8000, '-$80.00', '-$80'),
    fact('count', 25, '25'),
    fact('count', 1027, '1,027'),
    fact('percent', 0.1234, '12.3%', '12%'),
    fact('percent', -0.4, '-40%'),
  ],
  periods: [
    { from: '2026-12-01', to: '2026-12-15', phrase: 'this month', label: 'Dec 1 – 15, 2026' },
    {
      from: '2026-09-18',
      to: '2026-12-15',
      phrase: 'in the past 90 days',
      label: 'Sep 18 – Dec 15, 2026',
    },
  ],
  phrases: ['7-Eleven', 'Forever 21', 'Groceries', 'Dec 6 – 12'],
  notes: [],
};
const CO: Facts = {
  ...EN,
  locale: 'es',
  currency: 'COP',
  numbers: [
    fact('money', 2_000_000, '$ 20.000'),
    fact('money', 123_456_800, '$ 1.234.568', '$ 1.235.000'),
    fact('money', 200_000_000, '$ 2.000.000'),
    fact('count', 25, '25'),
    fact('count', 1027, '1.027'),
    fact('percent', 0.1234, '12,3%', '12%'),
  ],
  periods: [
    { from: '2026-12-01', to: '2026-12-15', phrase: 'este mes', label: '1/12/2026 a 15/12/2026' },
    {
      from: '2026-10-01',
      to: '2026-12-15',
      phrase: 'en los últimos 3 meses',
      label: '1/10/2026 a 15/12/2026',
    },
  ],
  phrases: ['Triple A', 'D1', 'Restaurante La 72'],
};

describe('parseLocaleNumber', () => {
  it('reads each locale’s separators', () => {
    expect(parseLocaleNumber('1,234.50', false)).toBe(1234.5);
    expect(parseLocaleNumber('1.234,50', true)).toBe(1234.5);
    expect(parseLocaleNumber('1234', false)).toBe(1234);
    expect(parseLocaleNumber('12.5', false)).toBe(12.5);
  });

  it.each(['1,23', '12,34,567', '1.2.3', '1.234,5', ',5', '1,2345'])(
    'refuses %s in English',
    (digits) => {
      expect(parseLocaleNumber(digits, false)).toBeNull();
    },
  );
});

describe('checkNumbers: text that passes', () => {
  it.each([
    'No numbers here.',
    'You spent $1,234.50 this month.',
    'You spent $1,235, about 12% of the total.',
    'You spent 1,234.50 dollars across 25 transactions.',
    'You spent $1,235 in 25 purchases; groceries were 12.3 percent.',
    'That is $20K, or 20 thousand dollars, or twenty thousand dollars.',
    'There were twenty-five transactions, and twelve percent were refunds.',
    'In the past 90 days you made 1,027 purchases.',
    'In those 15 days you spent $5.',
    'From December 1 to December 15, 2026 you spent $5.00.',
    'Between Dec 1–15 you spent $5.',
    'Between September 18th and December 15th, in 2026, you spent $5.',
    'Your top merchants were 7-Eleven and Forever 21.',
    'The busiest week was Dec 6 – 12.',
    'The change was -$80, or -40%.',
    'It fell 40%, by $80.',
    'One purchase stands out: $5.',
    '($1,235)',
  ])('English: %s', (text) => {
    expect(checkNumbers(text, EN)).toMatchObject({ ok: true, unknown: [] });
  });

  it.each([
    'Gastaste $ 20.000 este mes.',
    'Gastaste 20 mil pesos en 25 compras.',
    'Gastaste veinte mil pesos en veinticinco compras.',
    'Gastaste $20.000, el 12,3 % del total.',
    'Gastaste 1.235 mil pesos, un 12 por ciento del total.',
    'Fueron dos millones de pesos, o $ 2 millones.',
    'En los últimos 3 meses hiciste 1.027 compras.',
    'En estos tres meses gastaste 20.000 COP.',
    'Del 1 al 15 de diciembre de 2026 gastaste $ 20.000.',
    'Pagaste $ 20.000 en Triple A, D1 y Restaurante La 72.',
    'Una compra sobresale: $ 20.000.',
  ])('Spanish: %s', (text) => {
    expect(checkNumbers(text, CO)).toMatchObject({ ok: true, unknown: [] });
  });
});

describe('checkNumbers: near misses that must fail', () => {
  it.each<[string, string, string]>([
    ['a digit off', 'You spent $1,234.60.', '$1,234.60'],
    ['rounded the wrong way', 'You spent $1,234.', '$1,234'],
    ['too round', 'You spent about $1,200.', '$1,200'],
    ['compact but rounder than the facts', 'You spent $1.2K.', '$1.2K'],
    ['a decimal comma in English', 'You spent $1.234,50.', '$1.234,50'],
    ['broken grouping', 'You spent $12,34.50.', '$12,34.50'],
    ['another currency', 'You spent 1,235 pesos.', '1,235 pesos'],
    ['another symbol', 'You spent €1,235.', '€1,235'],
    ['an amount with no currency', 'You spent 1,235.', '1,235'],
    ['a count that is only an amount', 'You made 5 purchases.', '5'],
    ['a count that is only a date', 'You made 15 purchases.', '15'],
    ['an amount that is only a count', 'You spent $25.', '$25'],
    ['a percentage that is only a count', 'That is 25%.', '25%'],
    ['a count that is only a percentage', 'You made 12 purchases.', '12'],
    ['a percentage a point off', 'That is 13%.', '13%'],
    ['the wrong sign', 'The change was +$80.', '$80'],
    ['a wrong number in words', 'You made twenty-six purchases.', 'twenty-six'],
    ['a wrong amount in words', 'You spent thirty thousand dollars.', 'thirty thousand dollars'],
    ['a multiple', 'You spent twice as much.', 'twice'],
    ['a multiple in digits', 'You spent 25x more.', '25x'],
    ['a multiple with "times"', 'You went 25 times.', '25 times'],
    ['a fraction', 'That is half of it.', 'half'],
    ['a fraction in digits', 'That is 1/2 of it.', '1/2'],
    ['a fraction character', 'That is ½ of it.', '½'],
    ['a vague amount', 'You spent thousands.', 'thousands'],
    ['a rank', 'It was your 2nd biggest.', '2nd'],
    ['a date outside the periods', 'On December 16 you spent $5.', 'December 16'],
    ['half a range outside them', 'From December 1–16 you spent $5.', 'December 1–16'],
    ['another year', 'In 2025 you spent $5.', '2025'],
    ['a year on the right day', 'On December 15, 2025 you spent $5.', 'December 15, 2025'],
    ['another length', 'In those 14 days you spent $5.', '14 days'],
    ['a label cut short', 'The busiest week was Dec 6 – 123.', 'Dec 6'],
    ['a name with another number', 'You went to Forever 22.', '22'],
    ['digits of another script', 'You made ٢٥ purchases.', '٢٥'],
  ])('%s', (_, text, unknown) => {
    const check = checkNumbers(text, EN);
    expect(check.ok).toBe(false);
    expect(check.unknown[0]).toContain(unknown);
  });

  it.each<[string, string, string]>([
    ['a thousand times off', 'Gastaste $ 20.', '$ 20'],
    ['mil for millones', 'Gastaste 20 millones de pesos.', '20 millones de pesos'],
    ['English separators', 'Gastaste $ 1,234,568.', '$ 1,234,568'],
    ['dollars', 'Gastaste 20.000 dólares.', '20.000 dólares'],
    ['a wrong amount in words', 'Gastaste veintiún mil pesos.', 'veintiún mil pesos'],
    ['a wrong count in words', 'Hiciste treinta y cinco compras.', 'treinta y cinco'],
    ['a multiple', 'Gastaste el doble.', 'doble'],
    ['a verb for a multiple', 'Tu gasto se duplicó.', 'duplicó'],
    ['a fraction', 'Es la mitad del total.', 'mitad'],
    ['a date outside the periods', 'El 16 de diciembre gastaste $ 20.000.', '16 de diciembre'],
    ['another length', 'En los últimos 6 meses gastaste $ 20.000.', '6 meses'],
    ['times', 'Fuiste 25 veces.', '25 veces'],
  ])('Spanish: %s', (_, text, unknown) => {
    const check = checkNumbers(text, CO);
    expect(check.ok).toBe(false);
    expect(check.unknown[0]).toContain(unknown);
  });

  it('needs COP named in English, where "$" would read as dollars', () => {
    const facts: Facts = {
      ...EN,
      currency: 'COP',
      numbers: [fact('money', 2_000_000, 'COP 20,000')],
    };
    expect(checkNumbers('You spent COP 20,000.', facts).ok).toBe(true);
    expect(checkNumbers('You spent 20,000 pesos.', facts).ok).toBe(true);
    expect(checkNumbers('You spent $20,000.', facts).ok).toBe(false);
  });

  it('fails on one bad number among good ones, and names only that one', () => {
    const check = checkNumbers('You spent $1,235 in 25 purchases, 13% on groceries.', EN);
    expect(check.ok).toBe(false);
    expect(check.unknown).toEqual(['13%']);
    expect(check.found).toHaveLength(3);
  });

  it('reads a bucket’s month next to a day as a date, not as the bucket', () => {
    const en: Facts = { ...EN, phrases: ['December', 'Dec 1', 'Dec 2026'] };
    const es: Facts = { ...CO, phrases: ['diciembre', 'dic de 2026'] };
    const ok = (text: string, f: Facts) => checkNumbers(text, f).ok;
    expect(ok('It peaked in December, with 25 transactions.', en)).toBe(true);
    expect(ok('Dec 2026 was high, and Dec 1 too.', en)).toBe(true);
    expect(ok('From December 1 to December 15.', en)).toBe(true);
    expect(ok('Over 21 months ago, 25 transactions.', { ...en, phrases: ['21 months ago'] })).toBe(
      true,
    );
    expect(ok('En diciembre, hasta el 15 de dic de 2026.', es)).toBe(true);
    // 25 is a number of transactions here, not a day the period ends on.
    expect(ok('It ended on December 25.', en)).toBe(false);
    expect(ok('It covers Dec 1 – 25.', en)).toBe(false);
    expect(ok('It ended on 25 Dec 2026.', en)).toBe(false);
    expect(ok('Terminó el 25 de diciembre.', es)).toBe(false);
    expect(ok('Terminó el 25 de dic de 2026.', es)).toBe(false);
  });

  it('does not take ordinary words for numbers', () => {
    for (const word of ['constructor', 'toString', 'one', 'a', 'and']) {
      expect(checkNumbers(`The ${word} of it.`, EN).found).toEqual([]);
    }
  });
});
