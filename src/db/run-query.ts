import type pg from 'pg';

import type { CompiledQuery } from '../core/compile.ts';

/** Plan 3, 6.5: a data query may run for two seconds. */
export const STATEMENT_TIMEOUT = '2s';

/** Postgres cancelled the query at STATEMENT_TIMEOUT. */
export class QueryTimeoutError extends Error {
  constructor(options?: ErrorOptions) {
    super(`The query took longer than ${STATEMENT_TIMEOUT}.`, options);
    this.name = 'QueryTimeoutError';
  }
}

const CANCELLED = '57014';

/**
 * Runs one statement as `lupa_reader`, in a read-only transaction with a timeout (ADR 0004). The
 * statement goes through the extended protocol even when it has no parameters: Postgres then
 * refuses text that holds a second statement, such as one that resets the role.
 */
export async function runStatement(
  pool: pg.Pool,
  { sql, params }: Pick<CompiledQuery, 'sql' | 'params'>,
): Promise<Record<string, unknown>[]> {
  const client = await pool.connect();
  let broken: Error | undefined;
  try {
    // Constant text, sent in one round trip. The settings end with the transaction.
    await client.query(
      `BEGIN READ ONLY; SET LOCAL ROLE lupa_reader; SET LOCAL statement_timeout = '${STATEMENT_TIMEOUT}'`,
    );
    const config: pg.QueryConfig & { queryMode: 'extended' } = {
      text: sql,
      values: params,
      queryMode: 'extended',
    };
    const { rows } = await client.query<Record<string, unknown>>(config);
    await client.query('COMMIT');
    return rows;
  } catch (error) {
    // Without a clean rollback the connection might keep the role: don't return it to the pool.
    await client.query('ROLLBACK').catch((failure: unknown) => {
      broken = failure instanceof Error ? failure : new Error(String(failure));
    });
    if (error instanceof Error && 'code' in error && error.code === CANCELLED) {
      throw new QueryTimeoutError({ cause: error });
    }
    throw error;
  } finally {
    client.release(broken);
  }
}

/** Runs a compiled spec and reads its rows into the result. */
export async function runQuery<Result>(
  pool: pg.Pool,
  query: CompiledQuery<Result>,
): Promise<Result> {
  return query.decode(await runStatement(pool, query));
}
