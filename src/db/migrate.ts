import { fileURLToPath } from 'node:url';

import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';

import { createPool } from './client.ts';

export const MIGRATIONS_FOLDER = fileURLToPath(new URL('./migrations', import.meta.url));

/**
 * The advisory lock key that migrations and seeding hold, so two builds that reach one database
 * at once take turns instead of applying the same DDL twice. Any fixed bigint works.
 */
export const DEPLOY_LOCK_KEY = 6_150_220_001;

/**
 * Applies every migration in src/db/migrations that hasn't run yet, in order, recording them in
 * drizzle.__drizzle_migrations. Running it again is a no-op; concurrent runs wait for each other.
 * Use the unpooled connection.
 */
export async function runMigrations(connectionString: string): Promise<void> {
  const pool = createPool(connectionString, 1);
  try {
    const client = await pool.connect();
    try {
      await client.query('SELECT pg_advisory_lock($1)', [DEPLOY_LOCK_KEY]);
      try {
        await migrate(drizzle(client), { migrationsFolder: MIGRATIONS_FOLDER });
      } finally {
        await client.query('SELECT pg_advisory_unlock($1)', [DEPLOY_LOCK_KEY]);
      }
    } finally {
      client.release();
    }
  } finally {
    await pool.end();
  }
}
