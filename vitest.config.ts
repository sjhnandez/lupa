import path from 'node:path';

import { storybookTest } from '@storybook/addon-vitest/vitest-plugin';
import { playwright } from '@vitest/browser-playwright';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const alias = { '@': path.join(import.meta.dirname, 'src') };

// Test layers (plan 10.1). Each project runs on its own: `vitest run --project <name>`.
export default defineConfig({
  resolve: { alias },
  test: {
    coverage: {
      provider: 'v8',
      // Coverage is reported everywhere but gated only on src/core, at 90% of lines (plan 10.1).
      include: ['src/core/**/*.ts'],
      exclude: ['**/*.test.ts', '**/*.int.test.ts'],
      thresholds: { lines: 90 },
      reporter: ['text', 'html', 'lcov'],
    },
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          environment: 'node',
          include: [
            'src/**/*.test.ts',
            'scripts/**/*.test.ts',
            'test/**/*.test.ts',
            'evals/**/*.test.ts',
          ],
          exclude: ['**/*.int.test.ts', '**/node_modules/**'],
          // It imports next/server without an extension, which Node alone doesn't find (src/proxy.test.ts).
          server: { deps: { inline: ['next-intl'] } },
        },
      },
      {
        extends: true,
        plugins: [react()],
        test: {
          name: 'component',
          environment: 'jsdom',
          include: ['src/**/*.test.tsx'],
          setupFiles: ['./test/setup/dom.ts'],
        },
      },
      {
        extends: true,
        // Through scripts/test-contract.ts, which chooses the module.
        test: {
          name: 'contract',
          environment: 'node',
          include: ['test/contract/**/*.contract.ts'],
          testTimeout: 40_000,
        },
      },
      // Every story in both themes (plan 10.2). A story with a theme of its own keeps it.
      ...(['light', 'dark'] as const).map((theme) => ({
        extends: true as const,
        plugins: [storybookTest({ configDir: path.join(import.meta.dirname, '.storybook') })],
        test: {
          name: `storybook-${theme}`,
          env: { VITE_STORIES_THEME: theme },
          browser: {
            enabled: true,
            headless: true,
            provider: playwright({}),
            instances: [{ browser: 'chromium' as const }],
          },
        },
      })),
      {
        extends: true,
        test: {
          name: 'integration',
          environment: 'node',
          include: ['src/**/*.int.test.ts', 'test/**/*.int.test.ts', 'evals/**/*.int.test.ts'],
          // Starting a Postgres container takes a few seconds; queries against it are fast.
          hookTimeout: 120_000,
          testTimeout: 30_000,
        },
      },
    ],
  },
});
