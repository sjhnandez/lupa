import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { foldForSearch, MAX_MERCHANT_QUERY } from '@/core/search-text';
import { allMerchants, DATASET_IDS, LONG_TAIL, type DatasetId } from '@/data/catalog';

import { createAppDatabase, startPostgres, type TestDatabase } from '../../test/helpers/postgres';

import { createDb } from './client';
import { DEFAULT_MERCHANTS, findMerchants, MAX_MERCHANTS, MIN_SIMILARITY } from './find-merchants';
import { runMigrations } from './migrate';
import { seedCatalog } from './seed';

let container: TestDatabase | undefined;
let pool: pg.Pool;

beforeAll(async () => {
  container = await startPostgres();
  const url = await createAppDatabase(container, 'lupa_merchants');
  await runMigrations(url);
  const created = createDb(url, { max: 4 });
  pool = created.pool;
  await seedCatalog(created.db);
}, 120_000);

afterAll(async () => {
  await pool.end();
  await container?.stop();
});

const find = (id: DatasetId, query: string, limit?: number) =>
  findMerchants(pool, id, query, limit);
const names = async (id: DatasetId, query: string, limit?: number) =>
  (await find(id, query, limit)).map((m) => m.name);

describe('findMerchants (plan 6.3)', () => {
  it.each<[DatasetId, string, string]>([
    ['us', 'H-E-B', 'H-E-B'],
    ['us', 'heb', 'H-E-B'],
    ['us', 'TRADER JOES', "Trader Joe's"],
    ['us', 'trader joe’s', "Trader Joe's"],
    ['us', 'at&t', 'AT&T'],
    ['us', 'apple', 'Apple Store'],
    ['co', 'exito', 'Éxito'],
    ['co', 'ÉXITO', 'Éxito'],
    ['co', 'd1', 'D1'],
    ['co', 'mercadolibre', 'Mercado Libre'],
    ['co', 'ara', 'Ara'],
  ])('%s: "%s" is %s, by name or alias', async (id, query, expected) => {
    const [first, ...rest] = await find(id, query);
    expect(first).toMatchObject({ name: expected, match: 'exact', score: 1 });
    expect(rest.map((m) => m.match)).not.toContain('similar');
  });

  it('takes the words of a name in any order', async () => {
    expect((await find('us', 'eats uber'))[0]).toMatchObject({ name: 'Uber Eats', match: 'exact' });
  });

  it('puts Uber ahead of Uber Eats, and finds Uber Eats by its own name', async () => {
    expect(await find('us', 'uber')).toEqual([
      { id: 'us_uber', name: 'Uber', categoryId: 'ride_hailing', match: 'exact', score: 1 },
      { id: 'us_uber_eats', name: 'Uber Eats', categoryId: 'delivery', match: 'word', score: 0.5 },
    ]);
    expect((await names('us', 'uber eats'))[0]).toBe('Uber Eats');
    expect((await names('co', 'didi'))[0]).toBe('DiDi');
  });

  it.each<[DatasetId, string, string]>([
    ['us', 'starbux', 'Starbucks'],
    ['us', 'chipolte', 'Chipotle'],
    ['us', 'cotsco', 'Costco'],
    ['us', 'netflx', 'Netflix'],
    ['us', 'mc donalds', "McDonald's"],
    ['us', 'perls bbq', "Pearl's BBQ"],
    ['co', 'exitto', 'Éxito'],
    ['co', 'olimpika', 'Olímpica'],
    ['co', 'juan baldes', 'Juan Valdez Café'],
    ['co', 'alcosto', 'Alkosto'],
    ['co', 'drogeria san roque', 'Droguería San Roque'],
  ])('%s: "%s" suggests %s, as a similar spelling', async (id, query, expected) => {
    expect((await find(id, query))[0]).toMatchObject({ name: expected, match: 'similar' });
  });

  it('puts the right merchant first for a typo in almost any name, long tail included', async () => {
    let first = 0;
    const missed: string[] = [];
    const typos = DATASET_IDS.flatMap((id) =>
      allMerchants(id).flatMap((m, i) => {
        const name = foldForSearch(m.name);
        // Two neighbouring letters swapped, at a place that varies: the hardest single typo.
        const at = 1 + (i % Math.max(1, name.length - 2));
        const typo =
          name.slice(0, at) + (name[at + 1] ?? '') + (name[at] ?? '') + name.slice(at + 2);
        return name.length >= 5 && typo !== name ? [{ id, typo, merchant: m.id }] : [];
      }),
    );
    expect(typos.length).toBeGreaterThan(1200);
    for (const { id, typo, merchant } of typos) {
      const found = (await find(id, typo)).map((m) => m.id);
      if (found[0] === merchant) first += 1;
      if (!found.includes(merchant)) missed.push(`${merchant}: ${typo}`);
    }
    expect(first / typos.length).toBeGreaterThan(0.95);
    expect(missed.length / typos.length, missed.join(', ')).toBeLessThan(0.02);
  });

  it('finds every merchant first by its exact name', async () => {
    for (const id of DATASET_IDS) {
      for (const m of allMerchants(id)) {
        expect((await find(id, m.name))[0], m.name).toMatchObject({ id: m.id, match: 'exact' });
      }
    }
  });

  it('completes a word as it is typed, named merchants before the long tail', async () => {
    expect((await names('co', 'mer'))[0]).toBe('Mercado Libre');
    expect((await names('us', 'starb'))[0]).toBe('Starbucks');
    const tail = new Set(LONG_TAIL.us.map((m) => m.name));
    const coffee = await find('us', 'coffee', MAX_MERCHANTS);
    expect(coffee.every((m) => m.match === 'word')).toBe(true);
    const isTail = coffee.map((m) => tail.has(m.name));
    expect(isTail).toContain(true);
    expect(isTail).toEqual(isTail.toSorted((a, b) => Number(a) - Number(b)));
  });

  it('suggests other spellings only when no name or word matches, and never far ones', async () => {
    expect(await names('us', 'apple')).toEqual(['Apple Store', 'Apple TV+']);
    for (const m of await find('us', 'burger king')) {
      expect(m.match).toBe('similar');
      expect(m.score).toBeGreaterThanOrEqual(MIN_SIMILARITY);
    }
    expect(await find('us', 'kfc')).toEqual([]);
    expect(await find('us', 'xyzzy')).toEqual([]);
  });

  it('stays inside the dataset', async () => {
    expect((await find('co', 'starbucks')).map((m) => m.id)).toEqual(['co_starbucks']);
    expect((await find('us', 'exito')).map((m) => m.id)).not.toContain('co_exito');
  });

  it.each(['', '   ', '%', '_', '&', '+ &', '¿?', '\0'])(
    'finds nothing for %j, which has no letters or digits',
    async (query) => {
      expect(await find('us', query)).toEqual([]);
    },
  );

  it.each(["'; drop table merchants; --", 'uber\\', 'uber%', '\0uber', '\ud800 uber'])(
    'reads %j as plain words',
    async (query) => {
      await expect(find('us', query)).resolves.toBeInstanceOf(Array);
      expect((await names('us', 'uber'))[0]).toBe('Uber');
    },
  );

  it('keeps the number of results between 1 and the maximum', async () => {
    expect(await find('us', 's')).toHaveLength(DEFAULT_MERCHANTS);
    expect(await find('us', 's', 3)).toHaveLength(3);
    expect(await find('us', 's', 0)).toHaveLength(1);
    expect(await find('us', 's', 10_000)).toHaveLength(MAX_MERCHANTS);
  });

  it('reads no further than the longest query allowed', async () => {
    const long = `uber${' '.repeat(MAX_MERCHANT_QUERY)}starbucks`;
    expect((await names('us', long))[0]).toBe('Uber');
  });
});
