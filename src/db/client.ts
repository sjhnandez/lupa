import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';

import * as schema from './schema.ts';
import { reasonFor } from './reason.ts';
import { databaseUrl } from './url.ts';

export type Db = NodePgDatabase<typeof schema>;
/** A database with the pool behind it, which `runStatement` takes. Transactions don't have one. */
export type PooledDb = Db & { $client: pg.Pool };

/**
 * How long to wait for a connection, whether a new one or a free one in the pool. pg's own default
 * is forever. Neon takes about a second to wake up.
 */
const CONNECT_TIMEOUT_MS = 5000;

/**
 * A node-postgres pool that survives losing a connection, as when Neon scales to zero. Both
 * losses below are uncaught exceptions without a listener:
 *
 * - an idle connection: the pool emits 'error', drops the client and opens a new one later;
 * - one in use: the pool isn't listening then, so the client emits 'error' itself. The running
 *   query rejects, or the next one does, often without the reason, so it is logged here.
 */
export function createPool(connectionString: string, max: number): pg.Pool {
  const pool = new pg.Pool({
    connectionString,
    max,
    connectionTimeoutMillis: CONNECT_TIMEOUT_MS,
  });
  pool.on('error', (error) => {
    console.error(`Idle database connection dropped from the pool: ${reasonFor(error)}`);
  });
  pool.on('connect', (client) => {
    client.on('error', (error) => {
      console.error(`Database connection lost: ${reasonFor(error)}`);
    });
  });
  return pool;
}

/** A Drizzle database over a node-postgres pool. The caller ends the pool when done. */
export function createDb(connectionString: string, { max = 5 }: { max?: number } = {}) {
  const pool = createPool(connectionString, max);
  return { db: drizzle(pool, { schema }), pool };
}

let shared: ReturnType<typeof createDb> | undefined;

/**
 * The app's database, over one pool per instance, created on first use from DATABASE_URL
 * (Neon's pooled connection on Vercel).
 */
export function sharedDb(): PooledDb {
  shared ??= createDb(databaseUrl('pooled'));
  return shared.db;
}
