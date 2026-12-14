import { describe, expect, it } from 'vitest';

import { foldForSearch } from '@/core/search-text';

import { allMerchants, CATALOGS, CHILD_IDS, DATASET_IDS, LONG_TAIL } from '.';
import { longTailMerchants } from './long-tail';

describe.each(DATASET_IDS)('the long tail of %s (plan 6.3)', (datasetId) => {
  const tail = LONG_TAIL[datasetId];

  it('has 500 merchants, 16 of them in the trip city', () => {
    expect(tail).toHaveLength(500);
    expect(tail.filter((m) => m.area === 'trip')).toHaveLength(16);
  });

  it('is deterministic', () => {
    expect(longTailMerchants(datasetId)).toEqual(tail);
  });

  it('has ids and names unique across the whole dataset, named merchants included', () => {
    const all = allMerchants(datasetId);
    expect(new Set(all.map((m) => m.id)).size).toBe(all.length);
    const names = all.map((m) => foldForSearch(m.name));
    expect(new Set(names).size).toBe(names.length);
    for (const m of tail) expect(m.id).toMatch(new RegExp(`^${datasetId}_lt_[a-z0-9_]+$`));
  });

  it('files every merchant under a child category with a positive typical amount', () => {
    for (const m of tail) {
      expect(CHILD_IDS, m.id).toContain(m.categoryId);
      expect(m.typical, m.id).toBeGreaterThan(0);
    }
  });

  it('prints descriptors in upper-case ASCII, ending with the city', () => {
    const city = datasetId === 'us' ? / AUSTIN TX$/ : / BARRANQUILLA$/;
    const tripCity = datasetId === 'us' ? / SAN DIEGO CA$/ : / SAN ANDRES$/;
    for (const m of tail) {
      expect(m.descriptor, m.id).toMatch(/^[A-Z0-9 &*+.'-]+$/);
      expect(m.descriptor, m.id).toMatch(m.area === 'trip' ? tripCity : city);
    }
  });

  it('gives every merchant its own descriptor, the name surviving the cut', () => {
    const names = tail.map((m) => m.descriptor.replace(/^SQ \*/, ''));
    expect(new Set(names).size).toBe(names.length);
  });

  it('marks the long tail in allMerchants, after the named merchants', () => {
    const all = allMerchants(datasetId);
    const named = CATALOGS[datasetId].merchants.length;
    expect(all.slice(0, named).every((m) => !m.longTail)).toBe(true);
    expect(all.slice(named).every((m) => m.longTail)).toBe(true);
    expect(all.some((m) => 'area' in m)).toBe(false);
  });
});

describe('long-tail templates', () => {
  it('include the plan examples', () => {
    const names = DATASET_IDS.flatMap((id) => LONG_TAIL[id].map((m) => m.name));
    expect(names.some((n) => n.startsWith('Panadería '))).toBe(true);
    expect(names.some((n) => /^Droguería Sant?[ao]? /.test(n))).toBe(true);
    expect(names.some((n) => n.endsWith("'s Hardware"))).toBe(true);
  });

  it("write the possessive of a name ending in s as s'", () => {
    const names = LONG_TAIL.us.map((m) => m.name);
    expect(names.some((n) => n.includes("s's "))).toBe(false);
  });
});
