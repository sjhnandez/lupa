import { describe, expect, it } from 'vitest';

import { foldForSearch, merchantSearchText } from './search-text';

describe('foldForSearch', () => {
  it.each([
    ['Éxito', 'exito'],
    ['OLÍMPICA', 'olimpica'],
    ['Peluquería Nancy', 'peluqueria nancy'],
    ["Trader Joe's", 'trader joes'],
    ["Tostao' Café & Pan", 'tostao cafe & pan'],
    ['H-E-B', 'h e b'],
    ['Disney+', 'disney+'],
    ['AT&T', 'at&t'],
    ['  Snooze, an A.M. Eatery  ', 'snooze an a m eatery'],
    ['', ''],
  ])('folds %j to %j', (input, expected) => {
    expect(foldForSearch(input)).toBe(expected);
  });

  it.each(['Trader Joe’s', 'Trader Joe‘s', 'Trader Joe´s', 'Trader Joeʼs', 'Trader Joe`s'])(
    'treats the apostrophe look-alike in %j as an apostrophe',
    (input) => {
      expect(foldForSearch(input)).toBe('trader joes');
    },
  );

  it('gives the same result for a query typed without accents or in capitals', () => {
    expect(foldForSearch('EXITO')).toBe(foldForSearch('Éxito'));
    expect(foldForSearch('cafe')).toBe(foldForSearch('Café'));
  });
});

describe('merchantSearchText', () => {
  it('joins the folded name and aliases once each', () => {
    expect(merchantSearchText('Éxito', ['almacenes exito', 'EXITO'])).toBe('exito almacenes exito');
  });

  it('drops aliases that fold to nothing', () => {
    expect(merchantSearchText('D1', ['  ', '-'])).toBe('d1');
  });
});
