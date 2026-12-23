import { fileURLToPath } from 'node:url';

// Mutation testing (plan 10.1): src/core and src/server must score at least 70%, and reasonFor,
// which moved from src/server to src/db, with them.
// Runs weekly and on the `mutation` label (mutation.yml), or locally with `pnpm mutation`.

/** The meaning of a query in words and numbers. */
const words = ['describe', 'facts', 'format', 'numbers'].map((name) => `src/core/${name}.ts`);
/** From a query to its answer. */
const queries = ['compile', 'engine', 'query', 'result'].map((name) => `src/core/${name}.ts`);

/**
 * What is mutated, in parts of about the same size. All of it takes over an hour on GitHub, so mutation.yml
 * runs the parts side by side, with MUTATION_PART. Each has to reach the threshold on its own. Without it,
 * everything runs. test/mutation.test.ts checks that no file is left out.
 *
 * @type {Record<string, string[]>}
 */
export const PARTS = {
  words,
  queries,
  core: ['src/core/**/*.ts', ...[...words, ...queries].map((name) => `!${name}`)],
  server: ['src/server/**/*.ts', 'src/db/reason.ts'],
};

/** @param {string | undefined} part */
export function filesOf(part) {
  if (!part) return ['src/core/**/*.ts', 'src/server/**/*.ts', 'src/db/reason.ts'];
  const files = PARTS[part];
  if (!files)
    throw new Error(`MUTATION_PART is not one of ${Object.keys(PARTS).join(', ')}: ${part}`);
  return files;
}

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
  mutate: [...filesOf(process.env.MUTATION_PART), '!src/**/*.test.ts', '!src/**/*.int.test.ts'],
  coverageAnalysis: 'perTest',
  thresholds: { high: 85, low: 70, break: 70 },
  reporters: ['clear-text', 'progress', 'html', 'json'],
  htmlReporter: { fileName: 'reports/mutation/index.html' },
  jsonReporter: { fileName: 'reports/mutation/mutation.json' },
  tempDirName: '.stryker-tmp',
};

export default config;
