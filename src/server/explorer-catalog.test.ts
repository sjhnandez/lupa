import { describe, expect, it } from 'vitest';

import { explorerCatalog } from './explorer-catalog';

describe('explorerCatalog', () => {
  it('names categories in the language asked, each parent before its children', () => {
    const { categories } = explorerCatalog('us', 'es');
    expect(categories.slice(0, 3)).toEqual([
      { id: 'food', name: 'Comida y bebida', parentId: null },
      { id: 'groceries', name: 'Mercado', parentId: 'food' },
      { id: 'restaurants', name: 'Restaurantes', parentId: 'food' },
    ]);
    let parent: string | null = null;
    for (const c of categories) {
      if (c.parentId === null) parent = c.id;
      else expect(c.parentId).toBe(parent);
    }
  });

  it("names the dataset's accounts with their last digits", () => {
    expect(explorerCatalog('co', 'en').accounts).toEqual([
      { id: 'co_checking', name: 'Savings (main debit) ••4821' },
      { id: 'co_credit', name: 'Credit card ••9034' },
      { id: 'co_savings', name: 'Scheduled savings ••1177' },
    ]);
  });
});
