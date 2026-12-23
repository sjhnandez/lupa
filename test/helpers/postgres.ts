import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import pg from 'pg';

/**
 * The same Postgres as docker-compose.yml (test/postgres-image.test.ts keeps
 * the two in step). Production runs Postgres 17 on Neon.
 */
export const POSTGRES_IMAGE = 'postgres:17.12-alpine';

export type TestDatabase = {
  container: StartedPostgreSqlContainer;
  /** Connection string for the owner role, like DATABASE_URL in the app. */
  url: string;
  stop: () => Promise<void>;
};

/**
 * Starts a throwaway Postgres for one test file (plan 10.1, integration layer).
 * Call it in beforeAll and `stop` in afterAll. M1 adds migrations and the reader role on top.
 */
export async function startPostgres(): Promise<TestDatabase> {
  const container = await new PostgreSqlContainer(POSTGRES_IMAGE)
    .withDatabase('lupa')
    .withUsername('lupa')
    .withPassword('lupa-test-only')
    .start()
    .catch((cause: unknown) => {
      // By this name, scripts/mutation-lib.ts tells it from a test that caught a mutant.
      throw new Error('Postgres did not start.', { cause });
    });
  return {
    container,
    url: container.getConnectionUri(),
    stop: async () => {
      await container.stop();
    },
  };
}

/**
 * Creates a database owned by `lupa_app`, a non-superuser role with CREATEROLE, as the app
 * connects on Neon, and returns its connection string. The role is created on first use.
 */
export async function createAppDatabase(db: TestDatabase, name: string): Promise<string> {
  const admin = new pg.Client({ connectionString: db.url });
  await admin.connect();
  try {
    const role = await admin.query("SELECT 1 FROM pg_roles WHERE rolname = 'lupa_app'");
    if (role.rowCount === 0) {
      await admin.query("CREATE ROLE lupa_app LOGIN CREATEROLE PASSWORD 'lupa-app-test-only'");
    }
    await admin.query(`CREATE DATABASE ${name} OWNER lupa_app`);
  } finally {
    await admin.end();
  }
  const url = new URL(db.url);
  url.username = 'lupa_app';
  url.password = 'lupa-app-test-only';
  url.pathname = `/${name}`;
  return url.toString();
}
