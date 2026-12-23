import { describe, expect, it } from 'vitest';

import type { Fact, FactKind, Facts } from './facts';
import { parseLocaleNumber } from './format';
import { checkNumbers } from './numbers';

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
  dates: [],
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

  it.each(['1,23', '12,34,567', '1234,567', '1.2.3', '1.234,5', ',5', '1,2345'])(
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
    'Groceries - $1,235, or 12% of the total.',
    'The change was –$80.',
    'In 2026 you spent $5. December, 2026 was quiet.',
    'On the 15th of December, or 15 December 2026, you spent $5.',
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
    'La media de este mes fue de $ 20.000.',
    'Entre el 1 y el 15 de diciembre gastaste $ 20.000.',
  ])('Spanish: %s', (text) => {
    expect(checkNumbers(text, CO)).toMatchObject({ ok: true, unknown: [] });
  });
});

describe('checkNumbers: numbers in words', () => {
  it.each<['en' | 'es', string, number[]]>([
    ['en', 'twenty-one purchases', [21]],
    ['en', 'one hundred and one purchases', [101]],
    ['en', 'one thousand one hundred dollars', [1100]],
    ['en', 'two thousand five hundred and ten dollars', [2510]],
    ['en', 'a million two hundred thousand dollars', [1_200_000]],
    ['en', 'ten and fifteen purchases', [10, 15]],
    ['en', 'ten fifteen purchases', [10, 15]],
    ['en', 'between two thousand and three thousand dollars', [2000, 3000]],
    ['en', 'two billion three million dollars', [2_003_000_000]],
    ['en', 'one purchase, a refund', []],
    ['en', 'zero purchases', [0]],
    ['en', 'two three purchases', [2, 3]],
    ['en', 'ten five purchases', [10, 5]],
    ['en', 'twenty thirty purchases', [20, 30]],
    ['en', 'twenty and five purchases', [20, 5]],
    ['en', 'twenty. Five purchases', [20, 5]],
    ['en', 'two thousand and three million dollars', [2000, 3_000_000]],
    ['en', 'five and', [5]],
    ['en', 'and five purchases', [5]],
    ['en', 'one hundred or five purchases', [100, 5]],
    ['en', 'twenty ten purchases', [20, 10]],
    ['en', 'twenty  five purchases', [25]],
    ['en', 'a hundred and thousand dollars', [100, 1000]],
    ['en', 'a thousand thousand dollars', [1000, 1000]],
    ['en', 'two thousand one hundred and five million dollars', [2_105_000_000]],
    ['es', 'doscientos cien compras', [200, 100]],
    ['es', 'treinta y una compras', [31]],
    ['es', 'treinta y cinco compras', [35]],
    ['es', 'ciento una compras', [101]],
    ['es', 'mil doscientas compras', [1200]],
    ['es', 'diez y quince compras', [10, 15]],
    ['es', 'dos mil y tres mil pesos', [2000, 3000]],
    ['es', 'dos mil millones de pesos', [2_000_000_000]],
    ['es', 'un millón doscientos mil pesos', [1_200_000]],
    ['es', 'dos millones trescientos cuarenta y un mil pesos', [2_341_000]],
    ['es', 'una compra y un reembolso', []],
    ['es', 'doscientas trescientas compras', [200, 300]],
    ['es', 'cuarenta y quince compras', [40, 15]],
    ['es', 'veinte y tres compras', [20, 3]],
    ['es', 'ciento y dos compras', [100, 2]],
    ['es', 'treinta y uno', [31]],
    ['es', '2 mil  millones de pesos', [2_000_000_000]],
  ])('%s: %s', (locale, text, values) => {
    expect(checkNumbers(text, locale === 'en' ? EN : CO).found.map((n) => n.value)).toEqual(values);
  });
});

describe('checkNumbers: fractions, multiples and vague amounts', () => {
  const EN_WORDS =
    'half,halves,halved,halving,twice,thrice,double,doubled,tripled,quadrupled,quintupled,twofold,ten-fold,a third,two thirds,a fourth,a fifth,a sixth,a seventh,an eighth,a ninth,a tenth,a quarter,one quarter,three quarters of it,a couple,a pair,a dozen,dozens,hundreds,thousands,millions,billions';
  const ES_WORDS =
    'la mitad,dos mitades,el doble,dobles,el triple,triples,el cuádruple,cuádruples,el quíntuple,quíntuples,se duplicó,se triplicó,se cuadruplicó,se quintuplicó,la tercera parte,la cuarta parte,la quinta parte,la sexta parte,la séptima parte,la octava parte,la novena parte,la décima parte,dos quintas partes,un tercio,dos tercios,un cuarto,tres cuartos,un quinto,un sexto,un séptimo,un octavo,un noveno,un décimo,medio millón,medio mil,media docena,medio centenar,millón y medio,un par,una docena,docenas,una decena,decenas,un centenar,centenares,cientos,un millar,millares,miles';

  it.each(EN_WORDS.split(','))('refuses "%s"', (words) => {
    expect(checkNumbers(`Groceries: ${words}.`, EN).ok).toBe(false);
  });

  it.each(ES_WORDS.split(','))('refuses "%s"', (words) => {
    expect(checkNumbers(`Mercado: ${words}.`, CO).ok).toBe(false);
  });

  it('refuses them with two spaces, in the plural, and beside a number that is right', () => {
    for (const words of ['a  quarter', 'quarters of it', 'quarters  of it', 'a  couple', '25 fold'])
      expect(checkNumbers(`Groceries: ${words}.`, EN).ok, words).toBe(false);
    const numbers = [fact('count', 1000, '1.000'), fact('count', 1e6, '1.000.000')];
    for (const words of [
      'se duplicaron',
      'la tercera  parte',
      'un  sexto',
      'medio  mil',
      'un millón y  medio',
      'un  par',
    ])
      expect(checkNumbers(`Mercado: ${words}.`, { ...CO, numbers }).ok, words).toBe(false);
  });

  it('does not see them inside other words', () => {
    expect(checkNumbers('Thirdly, behalf and pairing.', EN).ok).toBe(true);
    expect(checkNumbers('Milestone, familes y parte.', CO).ok).toBe(true);
  });
});

describe('checkNumbers: lengths', () => {
  const UNITS = [
    ['days', 'días'],
    ['weeks', 'semanas'],
    ['months', 'meses'],
    ['quarters', 'trimestres'],
    ['years', 'años'],
  ] as const;

  it.each(UNITS)('keep their unit: %s, %s', (en, es) => {
    const english: Facts = { ...EN, phrases: [`in the past 41 ${en}`] };
    const spanish: Facts = { ...CO, phrases: [`en los últimos 41 ${es}`] };
    for (const [otherEn, otherEs] of UNITS) {
      const same = otherEn === en;
      expect(checkNumbers(`Over those 41 ${otherEn}.`, english).ok).toBe(same);
      expect(checkNumbers(`Durante esos 41 ${otherEs}.`, spanish).ok).toBe(same);
    }
  });
});

describe('checkNumbers: reading around a number', () => {
  it('reads units and currencies in capitals too', () => {
    expect(checkNumbers('Over those 90 DAYS.', EN).ok).toBe(true);
    expect(checkNumbers('It was five DOLLARS.', EN).ok).toBe(true);
  });

  it('takes the label of a period out whole', () => {
    expect(checkNumbers('Del 1/12/2026 a 15/12/2026 gastaste $ 20.000.', CO).ok).toBe(true);
    expect(checkNumbers('Del 1/12/2026 a 14/12/2026 gastaste $ 20.000.', CO).ok).toBe(false);
  });

  it('takes no sign out with a searched text that is only a sign', () => {
    expect(checkNumbers('It was -$5.', { ...EN, phrases: ['-'] }).ok).toBe(false);
  });

  it('refuses an amount in two currencies', () => {
    expect(checkNumbers('It was $5 pesos.', EN).ok).toBe(false);
  });

  it('takes names out whole, longest first, whatever they hold', () => {
    const facts: Facts = {
      ...EN,
      phrases: ['Forever', 'Forever 21', 'Cine 5+ (2D)', 'Dec 6\u2009–\u200912', '7-Eleven'],
    };
    expect(checkNumbers('Forever 21, Cine 5+ (2D) and Dec 6 – 12.', facts).ok).toBe(true);
    expect(checkNumbers('At 7-Eleven 25 purchases cost $5.', facts).ok).toBe(true);
  });

  it('reads any way of writing the currency', () => {
    for (const text of ['US$1,235', 'USD 1,235', '1,235 USD', 'usd 1,235']) {
      expect(checkNumbers(`It was ${text}.`, EN).ok, text).toBe(true);
    }
    expect(checkNumbers('It was $5%.', EN).ok).toBe(false);
  });

  it('reads COP in English with English separators', () => {
    const facts: Facts = {
      ...EN,
      currency: 'COP',
      numbers: [fact('money', 2_000_000, 'COP 20,000')],
    };
    expect(checkNumbers('You spent COP 20.', facts).ok).toBe(false);
  });

  it('reads a sign at the start, in any kind of dash, but not a dash between words', () => {
    for (const text of ['-$80', '- $80', '−$80', '–$80', '(-$80)', 'Change:  - $80']) {
      expect(checkNumbers(text, EN).ok, text).toBe(true);
      expect(checkNumbers(text.replace('80', '5'), EN).ok, `${text} as 5`).toBe(false);
    }
    expect(checkNumbers('Groceries - 25 purchases', EN).ok).toBe(true);
    expect(checkNumbers('+$5', EN).ok).toBe(true);
    // The sign of one number isn't the sign of the next.
    expect(checkNumbers('Change: - $80, then $5', EN).ok).toBe(true);
    expect(checkNumbers('- 25 purchases', EN).ok).toBe(false);
    const nothing: Facts = { ...EN, numbers: [fact('money', 0, '$0.00', '$0')] };
    expect(['$0', '-$0', '+$0'].map((text) => checkNumbers(text, nothing).ok)).toEqual([
      true,
      false,
      false,
    ]);
  });

  it('accepts any year a period touches, and short months', () => {
    const facts: Facts = {
      ...CO,
      periods: [{ from: '2025-09-15', to: '2026-01-10', phrase: 'el periodo', label: 'el rango' }],
    };
    for (const text of ['En 2025', 'En 2026', 'El 15 de sep de 2025', 'El 15 sept. 2025']) {
      expect(checkNumbers(`${text} gastaste $ 20.000.`, facts).ok, text).toBe(true);
    }
    expect(checkNumbers('En 2024 gastaste $ 20.000.', facts).ok).toBe(false);
  });

  it('takes a number in words for a fact below zero, since words have no sign', () => {
    expect(checkNumbers('It fell forty percent.', EN).ok).toBe(true);
    expect(checkNumbers('It fell thirty percent.', EN).ok).toBe(false);
  });

  it('reports a number in words exactly as written', () => {
    expect(checkNumbers('You made twenty-six purchases.', EN).unknown).toEqual(['twenty-six']);
    expect(checkNumbers('You spent six dollars.', EN).unknown).toEqual(['six dollars']);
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
    ['a word number and one', 'You made twenty-five thousand and one purchases.', 'twenty-five'],
    ['two counts that add up to a fact', 'You made ten and fifteen purchases.', 'ten'],
    ['two counts side by side', 'You made ten, fifteen purchases.', 'ten'],
    ['the right length in another unit', 'In the past 90 months you spent $5.', '90 months'],
    ['a day of a label as a length', 'Over 18 days you spent $5.', '18 days'],
    ['a fifth', 'About a fifth was groceries.', 'fifth'],
    ['a quarter', 'One quarter of it was groceries.', 'One quarter'],
    ['a quarter of nothing', 'Groceries were over a quarter.', 'a quarter'],
    ['a multiple with "fold"', 'Spending rose threefold.', 'threefold'],
    ['a multiple with digits and "fold"', 'Spending rose 25-fold.', '25-fold'],
    ['a couple', 'You made a couple of purchases.', 'a couple'],
    ['a count that reads as a day', 'You made 15 December purchases.', '15'],
    ['an amount that reads as a year', 'You spent USD 2026.', '2026'],
    ['a count that reads as a year', 'You made 2026 purchases.', '2026'],
    ['a bare year after a verb', 'You spent 2026.', '2026'],
    ['a wrong sign typed as a dash', 'The change was –$5.', '$5'],
    ['a wrong sign after a colon', 'Change: - $5.', '$5'],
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
    ['half a range outside them', 'Entre el 1 y el 16 de diciembre.', '16 de diciembre'],
    ['another length', 'En los últimos 6 meses gastaste $ 20.000.', '6 meses'],
    ['times', 'Fuiste 25 veces.', '25 veces'],
    ['a fifth', 'Es la quinta parte del total.', 'quinta parte'],
    ['a fifth, shorter', 'Es un quinto del total.', 'quinto'],
    ['a quarter', 'Es casi un cuarto del total.', 'un cuarto'],
    ['four times', 'Tu gasto se cuadruplicó.', 'cuadruplicó'],
    ['half a million', 'Gastaste medio millón de pesos.', 'medio millón'],
    ['and a half', 'Gastaste dos millones y medio de pesos.', 'y medio'],
    ['a pair', 'Hiciste un par de compras.', 'un par'],
    ['the right length in another unit', 'En los últimos 3 años gastaste $ 20.000.', '3 años'],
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
    expect(ok('It ended on December 5.', { ...en, dates: ['2026-12-05'] })).toBe(true);
    expect(ok('It peaked on Dec 5, 2026.', { ...en, dates: ['2026-12-05'] })).toBe(true);
    expect(ok('It peaked on Dec 1, 2026.', en)).toBe(true);
    expect(ok('It peaked on Dec 1, 2025.', en)).toBe(false);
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
