import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { startPostgres, type TestDatabase } from '../helpers/postgres';

describe('the Postgres test container', () => {
  let db: TestDatabase;
  let client: pg.Client;

  beforeAll(async () => {
    db = await startPostgres();
    client = new pg.Client({ connectionString: db.url });
    await client.connect();
  });

  afterAll(async () => {
    await client.end();
    await db.stop();
  });

  it('runs Postgres 17, like Neon in production', async () => {
    const { rows } = await client.query<{ server_version: string }>('SHOW server_version');
    expect(rows[0]?.server_version).toMatch(/^17\./);
  });

  it('has pg_trgm, which merchant search needs (plan 6.3)', async () => {
    await client.query('CREATE EXTENSION IF NOT EXISTS pg_trgm');
    const { rows } = await client.query<{ near: number; far: number }>(
      "SELECT similarity('starbux', 'starbucks') AS near, similarity('starbux', 'olimpica') AS far",
    );
    const [scores] = rows;
    expect(scores?.near).toBeGreaterThan(0.3);
    expect(scores?.far).toBeLessThan(0.1);
  });
});
