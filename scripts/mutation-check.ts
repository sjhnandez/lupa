/**
 * Fails when mutants in Stryker's report were "caught" by a Postgres that didn't start, and not by a test
 * (docs/mutation-testing.md). mutation.yml runs it after `pnpm mutation`.
 */
import { readFileSync } from 'node:fs';

import { caughtByNoTest } from './mutation-lib.ts';

const file = process.argv[2] ?? 'reports/mutation/mutation.json';
const mutants = caughtByNoTest(JSON.parse(readFileSync(file, 'utf8')));
if (mutants.length > 0) {
  console.error(
    `✗ The score is too high. The set-up of a test failed, and no test saw these mutants:`,
  );
  for (const mutant of mutants) console.error(`  ${mutant}`);
  process.exit(1);
}
console.log('✓ Every mutant that was caught was caught by a test.');
