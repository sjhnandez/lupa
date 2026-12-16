import { describe, expect, it } from 'vitest';

import { foldCase, foldForSearch, merchantSearchText, sortName } from './search-text';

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

describe('foldCase', () => {
  it('lowercases and drops accents, and keeps everything else', () => {
    expect(foldCase('Café MÜLLER #12')).toBe('cafe muller #12');
    expect(foldCase("50% off_it's")).toBe("50% off_it's");
  });
});

describe('sortName', () => {
  it('puts accented names with their letter', () => {
    expect(['Frisby', 'Éxito', 'D1'].sort((a, b) => (sortName(a) < sortName(b) ? -1 : 1))).toEqual([
      'D1',
      'Éxito',
      'Frisby',
    ]);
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
