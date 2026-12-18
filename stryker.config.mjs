import { fileURLToPath } from 'node:url';

// Mutation testing (plan 10.1): src/core and src/server must score at least 70%, and reasonFor,
// which moved from src/server to src/db, with them.
// Runs weekly and on the `mutation` label (mutation.yml), or locally with `pnpm mutation`.
/** @type {import('@stryker-mutator/api/core').PartialStrykerOptions} */
const config = {
  packageManager: 'pnpm',
  // pnpm's isolated node_modules hides these from Stryker's automatic discovery, so they are
  // listed by resolved path.
  plugins: ['@stryker-mutator/vitest-runner', '@stryker-mutator/typescript-checker'].map((name) =>
    fileURLToPath(import.meta.resolve(name)),
  ),
  testRunner: 'vitest',
  vitest: { configFile: 'vitest.stryker.config.ts' },
  checkers: ['typescript'],
  tsconfigFile: 'tsconfig.json',
  mutate: [
    'src/core/**/*.ts',
    'src/server/**/*.ts',
    'src/db/reason.ts',
    '!src/**/*.test.ts',
    '!src/**/*.int.test.ts',
  ],
  coverageAnalysis: 'perTest',
  thresholds: { high: 85, low: 70, break: 70 },
  reporters: ['clear-text', 'progress', 'html'],
  htmlReporter: { fileName: 'reports/mutation/index.html' },
  tempDirName: '.stryker-tmp',
};

export default config;
