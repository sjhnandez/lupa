import { readdirSync } from 'node:fs';

import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { allMerchants, CATEGORIES, DATASET_IDS } from '@/data/catalog';

import {
  createAppDatabase as createAppDatabaseIn,
  startPostgres,
  type TestDatabase,
} from '../../test/helpers/postgres';

import { createDb, type Db } from './client';
import { deployDatabase, ProductionDatabaseError, recordedProductionHost } from './deploy';
import { MIGRATIONS_FOLDER, runMigrations } from './migrate';
import { DATA_TABLES } from './schema';
import { seedCatalog } from './seed';
import { databaseHost } from './url';

const TABLES = [
  'accounts',
  'ai_budget',
  'ai_cache',
  'ai_requests',
  'categories',
  'datasets',
  'deploy_target',
  'materialized_days',
  'merchants',
  'rate_limits',
  'transactions',
];
const BOOKKEEPING_TABLES = TABLES.filter((t) => !(DATA_TABLES as readonly string[]).includes(t));
const MERCHANT_COUNT = DATASET_IDS.reduce((n, id) => n + allMerchants(id).length, 0);
const MIGRATION_COUNT = readdirSync(MIGRATIONS_FOLDER).filter((f) => f.endsWith('.sql')).length;

let container: TestDatabase | undefined;
let app: pg.Pool | undefined;
let appUrl: string;

function appPool(): pg.Pool {
  if (!app) throw new Error('beforeAll did not finish');
  return app;
}

/** Like Neon: the app connects as a database owner with CREATEROLE, not as a superuser. */
async function createAppDatabase(name: string): Promise<string> {
  if (!container) throw new Error('no container');
  return createAppDatabaseIn(container, name);
}

/** Runs `fn` against a Drizzle database on its own pool, ending the pool afterwards. */
async function withDb<T>(url: string, fn: (db: Db) => Promise<T>): Promise<T> {
  const { db, pool } = createDb(url, { max: 1 });
  try {
    return await fn(db);
  } finally {
    await pool.end();
  }
}

/** Runs one statement as lupa_reader inside a transaction that is always rolled back. */
async function asReader(statement: string): Promise<pg.QueryResult> {
  const client = await appPool().connect();
  try {
    await client.query('BEGIN');
    await client.query('SET LOCAL ROLE lupa_reader');
    return await client.query(statement);
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
}

/** Runs one statement on its own connection to `url`. */
async function queryOn<R extends pg.QueryResultRow>(
  url: string,
  statement: string,
): Promise<pg.QueryResult<R>> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    return await client.query<R>(statement);
  } finally {
    await client.end();
  }
}

async function count(table: string, url = appUrl): Promise<number> {
  const { rows } = await queryOn<{ n: string }>(url, `SELECT count(*) AS n FROM ${table}`);
  return Number(rows[0]?.n);
}

beforeAll(async () => {
  container = await startPostgres();
  appUrl = await createAppDatabase('lupa_app');
  await runMigrations(appUrl);
  await withDb(appUrl, seedCatalog);
  app = new pg.Pool({ connectionString: appUrl, max: 2 });
});

afterAll(async () => {
  try {
    await app?.end();
  } finally {
    await container?.stop();
  }
});

describe('migrations', () => {
  it('create every table in plan 6.5, and deploy_target', async () => {
    const { rows } = await appPool().query<{ table_name: string }>(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY 1",
    );
    expect(rows.map((r) => r.table_name)).toEqual(TABLES);
  });

  it('run once: applying them again changes nothing', async () => {
    await runMigrations(appUrl);
    expect(await count('drizzle.__drizzle_migrations')).toBe(MIGRATION_COUNT);
  });

  it('wait for each other when two builds run them at once', async () => {
    const url = await createAppDatabase('lupa_race');
    await expect(Promise.all([runMigrations(url), runMigrations(url)])).resolves.toBeDefined();
    expect(await count('drizzle.__drizzle_migrations', url)).toBe(MIGRATION_COUNT);
  });

  it('enable pg_trgm and index merchant search text with trigrams', async () => {
    const ext = await appPool().query("SELECT 1 FROM pg_extension WHERE extname = 'pg_trgm'");
    expect(ext.rowCount).toBe(1);
    const idx = await appPool().query<{ indexdef: string }>(
      "SELECT indexdef FROM pg_indexes WHERE indexname = 'merchants_search_text_trgm_idx'",
    );
    expect(idx.rows[0]?.indexdef).toMatch(/USING gin \(search_text gin_trgm_ops\)/);
  });

  it('only accept a known week start', async () => {
    await expect(
      appPool().query("UPDATE datasets SET week_start = 'monday' WHERE id = 'co'"),
    ).rejects.toMatchObject({ code: '22P02' });
  });
});

describe('seed', () => {
  it('writes the whole catalog', async () => {
    expect(await count('datasets')).toBe(2);
    expect(await count('accounts')).toBe(6);
    expect(await count('categories')).toBe(CATEGORIES.length);
    expect(await count('merchants')).toBe(MERCHANT_COUNT);
  });

  it('is idempotent and follows catalog edits', async () => {
    await appPool().query("UPDATE merchants SET name = 'stale' WHERE id = 'us_heb'");
    await withDb(appUrl, seedCatalog);
    expect(await count('merchants')).toBe(MERCHANT_COUNT);
    const { rows } = await appPool().query<{ name: string }>(
      "SELECT name FROM merchants WHERE id = 'us_heb'",
    );
    expect(rows[0]?.name).toBe('H-E-B');
  });

  it('can run twice at once', async () => {
    await expect(
      Promise.all([withDb(appUrl, seedCatalog), withDb(appUrl, seedCatalog)]),
    ).resolves.toHaveLength(2);
    expect(await count('merchants')).toBe(MERCHANT_COUNT);
  });

  it('marks the long tail', async () => {
    const { rows } = await appPool().query<{ long_tail: boolean; n: string }>(
      'SELECT long_tail, count(*) AS n FROM merchants GROUP BY long_tail ORDER BY long_tail',
    );
    expect(rows.map((r) => [r.long_tail, Number(r.n)])).toEqual([
      [false, MERCHANT_COUNT - 1000],
      [true, 1000],
    ]);
  });

  it('stores a folded name to sort each merchant by', async () => {
    const { rows } = await appPool().query<{ sort_name: string }>(
      "SELECT sort_name FROM merchants WHERE id = 'co_exito'",
    );
    expect(rows).toEqual([{ sort_name: 'exito' }]);
    expect(await count("merchants WHERE sort_name = ''")).toBe(0);
  });

  it('stores folded search text that trigram search can rank', async () => {
    const exito = await appPool().query<{ search_text: string }>(
      "SELECT search_text FROM merchants WHERE id = 'co_exito'",
    );
    expect(exito.rows[0]?.search_text).toContain('exito');
    const { rows } = await appPool().query<{ id: string }>(
      "SELECT id FROM merchants WHERE dataset_id = 'us' ORDER BY similarity(search_text, 'starbux') DESC LIMIT 1",
    );
    expect(rows[0]?.id).toBe('us_starbucks');
  });
});

describe('lupa_reader (plan 6.5)', () => {
  it('has SELECT on exactly DATA_TABLES and no other table privilege', async () => {
    const { rows } = await appPool().query<{ table_name: string; privilege_type: string }>(
      "SELECT table_name, privilege_type FROM information_schema.role_table_grants WHERE grantee = 'lupa_reader' ORDER BY 1, 2",
    );
    expect(rows).toEqual(
      [...DATA_TABLES].sort().map((table) => ({ table_name: table, privilege_type: 'SELECT' })),
    );
  });

  it.each(DATA_TABLES)('can read %s', async (table) => {
    const result = await asReader(`SELECT count(*) AS n FROM ${table}`);
    expect(result.rows).toHaveLength(1);
  });

  it.each([
    "INSERT INTO datasets (id, label_en, label_es, currency, region, time_zone, week_start) VALUES ('xx', 'x', 'x', 'XXX', 'XX', 'UTC', 'mon')",
    "UPDATE merchants SET name = 'x' WHERE id = 'us_heb'",
    "DELETE FROM accounts WHERE id = 'us_savings'",
    'TRUNCATE transactions',
    "WITH gone AS (DELETE FROM accounts WHERE id = 'us_savings' RETURNING id) SELECT * FROM gone",
  ])('cannot write: %s', async (statement) => {
    await expect(asReader(statement)).rejects.toMatchObject({ code: '42501' });
  });

  it.each(BOOKKEEPING_TABLES)("can't read %s", async (table) => {
    await expect(asReader(`SELECT count(*) FROM ${table}`)).rejects.toMatchObject({
      code: '42501',
    });
  });

  it.each(['CREATE TABLE sneaky (id int)', 'CREATE TEMP TABLE sneaky AS SELECT * FROM datasets'])(
    "can't create tables: %s",
    async (statement) => {
      await expect(asReader(statement)).rejects.toMatchObject({ code: '42501' });
    },
  );
});

describe('deployDatabase (vercel-build)', () => {
  it('on production, migrates, seeds and records the host', async () => {
    const url = await createAppDatabase('lupa_deploy');
    const { seed, materialized } = await deployDatabase(url, 'production');
    expect(seed.merchants).toBe(MERCHANT_COUNT);
    expect(materialized.map((m) => [m.datasetId, m.insertedDays])).toEqual([
      ['us', 548],
      ['co', 548],
    ]);
    expect(await count('drizzle.__drizzle_migrations', url)).toBe(MIGRATION_COUNT);
    expect(await withDb(url, recordedProductionHost)).toBe(databaseHost(url));
  });

  it("on a preview, stops before changing anything when it is on production's database", async () => {
    const url = await createAppDatabase('lupa_deploy_fallback');
    await deployDatabase(url, 'production');
    await queryOn(url, "UPDATE merchants SET name = 'stale' WHERE id = 'us_heb'");

    await expect(deployDatabase(url, 'preview')).rejects.toBeInstanceOf(ProductionDatabaseError);
    await expect(deployDatabase(url, undefined)).rejects.toBeInstanceOf(ProductionDatabaseError);
    const { rows } = await queryOn<{ name: string }>(
      url,
      "SELECT name FROM merchants WHERE id = 'us_heb'",
    );
    expect(rows[0]?.name).toBe('stale');
  });

  it("on a preview, proceeds on its own branch, which carries production's host", async () => {
    const url = await createAppDatabase('lupa_deploy_branch');
    await deployDatabase(url, 'production');
    // A branch is a copy of main: same rows, its own host.
    await queryOn(url, "UPDATE deploy_target SET production_host = 'ep-main.example'");

    await expect(deployDatabase(url, 'preview')).resolves.toMatchObject({ seed: { datasets: 2 } });
    expect(await withDb(url, recordedProductionHost)).toBe('ep-main.example');
  });

  it('on a preview, proceeds when no production build has recorded a host yet', async () => {
    const url = await createAppDatabase('lupa_deploy_first');
    await expect(deployDatabase(url, 'preview')).resolves.toMatchObject({ seed: { datasets: 2 } });
    expect(await withDb(url, recordedProductionHost)).toBeUndefined();
  });
});
