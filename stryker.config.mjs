import { fileURLToPath } from 'node:url';

// Mutation testing (plan 10.1): src/core and src/server must score at least 70%, and reasonFor,
// which moved from src/server to src/db, with them.
// Runs weekly and on the `mutation` label (mutation.yml), or locally with `pnpm mutation`.

/** The meaning of a query in words and numbers. */
const words = ['describe', 'facts', 'format'].map((name) => `src/core/${name}.ts`);
/** Checks every number in an explanation. On its own it takes as long as another part. */
const numbers = ['src/core/numbers.ts'];
/** From a query to its answer. */
const queries = ['engine', 'query', 'result'].map((name) => `src/core/${name}.ts`);
/** What the integration tests are for: SQL, and the routes with their guards. Unit tests see little of it. */
const database = [
  'src/core/compile.ts',
  ...['ai-deps', 'ask', 'explain', 'live-call', 'rate-limit', 'read-spec', 'usage'].map(
    (name) => `src/server/${name}.ts`,
  ),
];

/**
 * What is mutated, in parts. All of it takes over an hour on GitHub, so mutation.yml runs the parts side by
 * side, with MUTATION_PART. Each has to reach the threshold on its own. `database` runs the integration tests
 * too, on a Postgres for each test file, so it needs Docker. Without a part, everything runs, on the unit
 * tests alone. test/mutation.test.ts checks that no file is left out. How to use it: docs/mutation-testing.md.
 *
 * @type {Record<string, string[]>}
 */
export const PARTS = {
  words,
  numbers,
  queries,
  core: [
    'src/core/**/*.ts',
    ...[...words, ...numbers, ...queries, ...database].map((name) => `!${name}`),
  ],
  server: ['src/server/**/*.ts', 'src/db/reason.ts', ...database.map((name) => `!${name}`)],
  database,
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
  // A mutant that waits for ever is stopped after this and half again the usual time, and counts as caught.
  // A Postgres that is slow to start is no sign of that, so this is longer than vitest.stryker.config.ts gives
  // it. Then it fails by name, and scripts/mutation-check.ts finds it.
  ...(process.env.MUTATION_PART === 'database' ? { timeoutMS: 150_000 } : {}),
  thresholds: { high: 85, low: 70, break: 70 },
  reporters: ['clear-text', 'progress', 'html', 'json'],
  htmlReporter: { fileName: 'reports/mutation/index.html' },
  jsonReporter: { fileName: 'reports/mutation/mutation.json' },
  tempDirName: '.stryker-tmp',
};

export default config;
