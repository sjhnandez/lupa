import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';

import * as schema from './schema.ts';

export type Db = NodePgDatabase<typeof schema>;

/** A Drizzle database over a node-postgres pool. The caller ends the pool when done. */
export function createDb(connectionString: string, { max = 5 }: { max?: number } = {}) {
  const pool = new pg.Pool({ connectionString, max });
  return { db: drizzle(pool, { schema }), pool };
}
