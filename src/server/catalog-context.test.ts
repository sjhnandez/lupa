import { describe, expect, it } from 'vitest';

import { catalogContext } from './catalog-context';

describe('catalogContext', () => {
  it('describes each dataset on its date', () => {
    expect(catalogContext('us', 'es', '2026-11-18')).toMatchObject({
      dataset: 'us',
      currency: 'USD',
      formattingLocale: 'es-US',
      timeZone: 'America/Chicago',
      today: '2026-11-18',
      weekStart: 'sun',
      window: { from: '2025-05-19', to: '2026-11-17' },
    });
    expect(catalogContext('co', 'es', '2026-11-18')).toMatchObject({
      currency: 'COP',
      formattingLocale: 'es-CO',
      weekStart: 'mon',
    });
  });

  it('names categories in both languages, each parent before its children', () => {
    const { categories, accounts } = catalogContext('co', 'en', '2026-11-18');
    expect(categories[0]).toEqual({
      id: 'food',
      parentId: null,
      en: 'Food and drink',
      es: 'Comida y bebida',
    });
    categories.forEach(({ parentId }, i) => {
      if (parentId === null) return;
      expect(categories.slice(0, i).some(({ id }) => id === parentId)).toBe(true);
    });
    expect(accounts.map(({ kind }) => kind).sort()).toEqual(['checking', 'credit', 'savings']);
  });

  it('holds no merchant and no account number', () => {
    const text = JSON.stringify(catalogContext('us', 'en', '2026-11-18'));
    expect(text).not.toMatch(/starbucks|4821|9034/i);
  });
});
