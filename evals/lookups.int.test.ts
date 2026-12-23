import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createDb } from '@/db/client';
import { findMerchants } from '@/db/find-merchants';
import { runMigrations } from '@/db/migrate';
import { seedCatalog } from '@/db/seed';

import { createAppDatabase, startPostgres, type TestDatabase } from '../test/helpers/postgres';

import { loadParseCases, type ParseCase } from './cases';

/**
 * What the merchant search says to the names in the eval cases. A module can only be as right as its tool:
 * a case whose merchant the search doesn't put first would fail every module, and blame it.
 */

let container: TestDatabase | undefined;
let pool: pg.Pool;

beforeAll(async () => {
  container = await startPostgres();
  const url = await createAppDatabase(container, 'lupa_eval_lookups');
  await runMigrations(url);
  const created = createDb(url, { max: 4 });
  pool = created.pool;
  await seedCatalog(created.db);
}, 120_000);

afterAll(async () => {
  await pool.end();
  await container?.stop();
});

const named = loadParseCases().filter((each) => each.mentions);
const find = ({ dataset, mentions = [] }: ParseCase) =>
  Promise.all(mentions.map((mention) => findMerchants(pool, dataset, mention)));

const queries = named.flatMap((each) =>
  each.expect.kind === 'query' ? [{ ...each, spec: each.expect.spec }] : [],
);
const clarifies = named.flatMap((each) =>
  each.expect.kind === 'clarify' ? [{ ...each, option: each.expect.acceptable }] : [],
);

describe('the names in the eval cases', () => {
  it('include exact names, misspelled ones, one that is not there, and ones that fit several', () => {
    expect(queries.filter(({ spec }) => spec.filters.merchants).length).toBeGreaterThan(12);
    expect(queries.filter(({ spec }) => spec.filters.text !== undefined)).toHaveLength(1);
    expect(clarifies.length).toBeGreaterThanOrEqual(4);
  });

  it.each(queries.filter(({ spec }) => spec.filters.merchants))(
    '$id: each merchant comes first for its name',
    async (each) => {
      const { include = [], exclude = [] } = each.spec.filters.merchants ?? {};
      const firsts = (await find(each)).map(([first]) => first?.id);
      expect(firsts.sort()).toEqual([...include, ...exclude].sort());
    },
  );

  it.each(queries.filter(({ spec }) => !spec.filters.merchants))(
    '$id: no merchant has the name, only a similar one',
    async (each) => {
      for (const matches of await find(each)) {
        expect(matches.filter(({ match }) => match !== 'similar')).toEqual([]);
      }
    },
  );

  it.each(clarifies)('$id: 2 to 4 match equally well, the option among them', async (each) => {
    const [matches = []] = await find(each);
    expect(matches.length).toBeGreaterThanOrEqual(2);
    expect(matches.length).toBeLessThanOrEqual(4);
    expect(matches.every(({ match }) => match === 'word')).toBe(true);
    expect(matches.map(({ id }) => id)).toContain(each.option?.filters.merchants?.include?.[0]);
  });
});
