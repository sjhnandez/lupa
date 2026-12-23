import path from 'node:path';

import { defineConfig } from 'vitest/config';

// What Stryker runs against each mutant. They live in src/core and src/server, so the browser projects in
// vitest.config.ts would only make each one slower. The integration tests run for the `database` part alone
// (stryker.config.mjs), since they start a Postgres.
const withDatabase = process.env.MUTATION_PART === 'database';

export default defineConfig({
  resolve: { alias: { '@': path.join(import.meta.dirname, 'src') } },
  test: {
    environment: 'node',
    include: withDatabase
      ? ['src/{core,server}/**/*.test.ts', 'src/app/api/**/*.test.ts']
      : ['src/**/*.test.ts'],
    exclude: [...(withDatabase ? [] : ['**/*.int.test.ts']), '**/node_modules/**'],
    env: { PROPERTY_RUNS_DIVISOR: '20' },
    ...(withDatabase ? { hookTimeout: 120_000, testTimeout: 30_000 } : {}),
    // As in vitest.config.ts, for src/proxy.test.ts.
    server: { deps: { inline: ['next-intl'] } },
  },
});
