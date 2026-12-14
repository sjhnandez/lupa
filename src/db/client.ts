import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';

import * as schema from './schema.ts';
import { databaseUrl } from './url.ts';

export type Db = NodePgDatabase<typeof schema>;

/**
 * A node-postgres pool that survives losing an idle connection. Neon closes connections when it
 * scales to zero, and the pool emits 'error' for an idle client it loses; with no listener that
 * is an uncaught exception. The pool drops the client and opens a new one on the next query.
 */
export function createPool(connectionString: string, max: number): pg.Pool {
  const pool = new pg.Pool({ connectionString, max });
  pool.on('error', (error) => {
    console.error(`Idle database connection lost: ${error.message}`);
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
export function sharedDb(): Db {
  shared ??= createDb(databaseUrl('pooled'));
  return shared.db;
}
