import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';

/**
 * The same Postgres as docker-compose.yml and the CI service (test/postgres-image.test.ts keeps
 * the three in step). Production runs Postgres 17 on Neon.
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
    .start();
  return {
    container,
    url: container.getConnectionUri(),
    stop: async () => {
      await container.stop();
    },
  };
}
