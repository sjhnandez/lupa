import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createAppDatabase, startPostgres, type TestDatabase } from '../../test/helpers/postgres';

import { createPool } from './client';
import { runMigrations } from './migrate';
import { QueryTimeoutError, runStatement } from './run-query';

let container: TestDatabase | undefined;
let pool: pg.Pool;

beforeAll(async () => {
  container = await startPostgres();
  const url = await createAppDatabase(container, 'lupa_run_query');
  await runMigrations(url);
  // One connection, so every test also checks what the one before left behind.
  pool = createPool(url, 1);
});

afterAll(async () => {
  await pool.end();
  await container?.stop();
});

const run = (sql: string, params: unknown[] = []) => runStatement(pool, { sql, params });
const connection = async () => {
  const { rows } = await pool.query<{ role: string; timeout: string; pid: number }>(
    "select current_user as role, current_setting('statement_timeout') as timeout, pg_backend_pid() as pid",
  );
  return rows[0];
};

describe('runStatement (plan 6.5, ADR 0004)', () => {
  it('runs as lupa_reader, read-only, with a 2-second timeout', async () => {
    expect(
      await run(
        "select current_user as role, current_setting('statement_timeout') as timeout, current_setting('transaction_read_only') as read_only, $1::int as param",
        [7],
      ),
    ).toEqual([{ role: 'lupa_reader', timeout: '2s', read_only: 'on', param: 7 }]);
  });

  it('leaves neither the role nor the timeout on the connection', async () => {
    await run('select 1');
    expect(await connection()).toMatchObject({ role: 'lupa_app', timeout: '0' });
  });

  it('has Postgres cancel a slow query after 2 seconds, then works again', async () => {
    const started = performance.now();
    await expect(run('select pg_sleep(10)')).rejects.toBeInstanceOf(QueryTimeoutError);
    const took = performance.now() - started;
    expect(took).toBeGreaterThan(1900);
    expect(took).toBeLessThan(5000);
    expect(await run('select 1 as one')).toEqual([{ one: 1 }]);
    expect(await connection()).toMatchObject({ role: 'lupa_app' });
  });

  it.each([
    ['with no parameters', 'select 1; reset role', []],
    ['with parameters', 'select $1::int; reset role', [1]],
    ['that ends the transaction', 'commit; delete from transactions', []],
  ])('refuses text with a second statement, %s', async (_, sql, params) => {
    await expect(run(sql, params)).rejects.toMatchObject({ code: '42601' });
  });

  it.each([
    ['deletes', 'delete from transactions'],
    [
      'deletes inside a select',
      'with gone as (delete from transactions returning id) select * from gone',
    ],
    ['creates a table', 'create table sneaky (id int)'],
  ])('refuses a statement that %s', async (_, sql) => {
    await expect(run(sql)).rejects.toMatchObject({ code: '25006' }); // read-only transaction
  });

  it.each(['ai_requests', 'ai_budget', 'deploy_target'])("can't read %s", async (table) => {
    await expect(run(`select * from ${table}`)).rejects.toMatchObject({ code: '42501' });
  });

  it('passes other errors through and keeps the connection', async () => {
    const before = await connection();
    await expect(run('select nope')).rejects.toMatchObject({ code: '42703' });
    expect((await connection())?.pid).toBe(before?.pid);
  });

  it('drops a connection that dies instead of returning it to the pool', async () => {
    const before = await connection();
    await expect(
      Promise.all([
        run('select pg_sleep(1)'),
        (async () => {
          const killer = new pg.Client({ connectionString: container?.url });
          await killer.connect();
          await new Promise((resolve) => setTimeout(resolve, 200));
          await killer.query('select pg_terminate_backend($1)', [before?.pid]);
          await killer.end();
        })(),
      ]),
    ).rejects.toThrow();
    expect((await connection())?.pid).not.toBe(before?.pid);
  });
});
