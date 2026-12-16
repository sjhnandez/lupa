import { describe, expect, it } from 'vitest';

import { foldForSearch } from '@/core/search-text';

import { CATALOGS, CATEGORIES, CHILD_IDS, DATASET_IDS, PARENT_IDS } from './index';

const PLAN_PARENTS = [
  'food',
  'transport',
  'housing',
  'shopping',
  'health',
  'entertainment',
  'travel',
  'education',
  'personal',
  'fees',
  'income',
  'transfers',
];

describe('categories (plan 6.2)', () => {
  it('has the twelve parents of the plan, in order, and 41 children', () => {
    expect(PARENT_IDS).toEqual(PLAN_PARENTS);
    expect(CHILD_IDS).toHaveLength(41);
  });

  it('has unique ids and sort keys', () => {
    expect(new Set(CATEGORIES.map((c) => c.id)).size).toBe(CATEGORIES.length);
    expect(new Set(CATEGORIES.map((c) => c.sort)).size).toBe(CATEGORIES.length);
  });

  it('puts every child under a parent with the same flow, and nests only one level', () => {
    for (const child of CATEGORIES.filter((c) => c.parentId !== null)) {
      const parent = CATEGORIES.find((c) => c.id === child.parentId);
      expect(parent?.parentId, child.id).toBeNull();
      expect(child.flow, child.id).toBe(parent?.flow);
    }
  });

  it('marks income as income and transfers as transfers; everything else is an expense', () => {
    const flowOf = (id: string) => CATEGORIES.find((c) => c.id === id)?.flow;
    expect(flowOf('salary')).toBe('income');
    expect(flowOf('refunds')).toBe('income');
    expect(flowOf('card_payment')).toBe('transfer');
    expect(flowOf('bank_fees')).toBe('expense');
  });

  it('names every category in English and Spanish', () => {
    for (const c of CATEGORIES) {
      expect(c.nameEn.trim(), c.id).not.toBe('');
      expect(c.nameEs.trim(), c.id).not.toBe('');
    }
  });
});

describe('datasets and accounts (plan 6.1)', () => {
  it('describes Austin in USD with Sunday weeks and Barranquilla in COP with Monday weeks', () => {
    expect(CATALOGS.us.dataset).toMatchObject({
      labelEn: 'Austin · USD',
      currency: 'USD',
      timeZone: 'America/Chicago',
      weekStart: 'sun',
    });
    expect(CATALOGS.co.dataset).toMatchObject({
      labelEn: 'Barranquilla · COP',
      currency: 'COP',
      timeZone: 'America/Bogota',
      weekStart: 'mon',
    });
  });

  it.each(DATASET_IDS)('gives %s a checking, a credit and a savings account', (id) => {
    const accounts = CATALOGS[id].accounts;
    expect(accounts.map((a) => [a.kind, a.last4])).toEqual([
      ['checking', '4821'],
      ['credit', '9034'],
      ['savings', '1177'],
    ]);
    for (const account of accounts) {
      expect(account.datasetId).toBe(id);
      expect(account.id.startsWith(`${id}_`)).toBe(true);
    }
  });

  it('names no bank in any account', () => {
    const names = DATASET_IDS.flatMap((id) =>
      CATALOGS[id].accounts.flatMap((a) => [a.nameEn, a.nameEs]),
    );
    for (const name of names) expect(name).not.toMatch(/bank|banco/i);
  });
});

describe.each(DATASET_IDS)('named merchants of %s (plan 6.3)', (datasetId) => {
  const { merchants } = CATALOGS[datasetId];

  it('has about 150', () => {
    expect(merchants.length).toBeGreaterThanOrEqual(140);
  });

  it('has unique ids prefixed with the dataset, and unique names', () => {
    expect(new Set(merchants.map((m) => m.id)).size).toBe(merchants.length);
    for (const m of merchants) expect(m.id.startsWith(`${datasetId}_`), m.id).toBe(true);
    const names = merchants.map((m) => foldForSearch(m.name));
    expect(new Set(names).size).toBe(names.length);
  });

  it('prints descriptors in ASCII, which text search relies on', () => {
    for (const m of merchants) expect(m.descriptor, m.id).toMatch(/^[\x20-\x7e]+$/);
  });

  it('files every merchant under a child category, with a positive typical amount', () => {
    for (const m of merchants) {
      expect(CHILD_IDS, m.id).toContain(m.categoryId);
      expect(m.typical, m.id).toBeGreaterThan(0);
      expect(m.datasetId).toBe(datasetId);
    }
  });

  it('covers every child category except refunds, which reuse the purchase merchant', () => {
    const used = new Set(merchants.map((m) => m.categoryId));
    expect(CHILD_IDS.filter((id) => !used.has(id))).toEqual(['refunds']);
  });

  it('uses only the {store} and {ref} placeholders in descriptors', () => {
    for (const m of merchants) {
      const placeholders = m.descriptor.match(/\{[^}]*\}/g) ?? [];
      for (const p of placeholders) expect(['{store}', '{ref}'], m.id).toContain(p);
    }
  });

  it('writes aliases in lower case without accents, as merchant search compares them', () => {
    for (const m of merchants) {
      for (const alias of m.aliases) expect(alias, m.id).toMatch(/^[a-z0-9 .'&+-]+$/);
    }
  });

  it("doesn't give one merchant's name to another as an alias", () => {
    const names = new Map(merchants.map((m) => [foldForSearch(m.name), m.id]));
    for (const m of merchants) {
      for (const alias of m.aliases) {
        const owner = names.get(foldForSearch(alias));
        expect(owner === undefined || owner === m.id, `${m.id}: ${alias}`).toBe(true);
      }
    }
  });
});

describe('merchants the plan relies on', () => {
  const byId = (id: string) =>
    DATASET_IDS.flatMap((d) => CATALOGS[d].merchants).find((m) => m.id === id);

  it('keeps rides and food delivery apart for Uber and DiDi (plan 5)', () => {
    expect(byId('us_uber')?.categoryId).toBe('ride_hailing');
    expect(byId('us_uber_eats')?.categoryId).toBe('delivery');
    expect(byId('co_didi')?.categoryId).toBe('ride_hailing');
    expect(byId('co_didi_food')?.categoryId).toBe('delivery');
  });

  it('has the merchants named in the example questions (plan 4.7)', () => {
    for (const id of ['us_costco', 'us_starbucks', 'co_exito', 'co_juan_valdez', 'co_tostao']) {
      expect(byId(id), id).toBeDefined();
    }
  });

  it('matches the pay and rent amounts of plan 6.1', () => {
    expect(byId('us_employer')?.typical).toBe(2450);
    expect(byId('us_greystar')?.typical).toBe(1650);
    expect(byId('co_employer')?.typical).toBe(2_900_000);
    expect(byId('co_inmobiliaria')?.typical).toBe(1_600_000);
  });
});
