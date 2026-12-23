import path from 'node:path';

import { defineConfig } from 'vitest/config';

// Stryker runs only the node unit tests: mutants live in src/core and src/server, and the
// browser and container projects in vitest.config.ts would only make each mutant slower.
export default defineConfig({
  resolve: { alias: { '@': path.join(import.meta.dirname, 'src') } },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    exclude: ['**/*.int.test.ts', '**/node_modules/**'],
    env: { PROPERTY_RUNS_DIVISOR: '20' },
    // As in vitest.config.ts, for src/proxy.test.ts.
    server: { deps: { inline: ['next-intl'] } },
  },
});
