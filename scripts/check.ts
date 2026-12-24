/**
 * `pnpm check`: every local gate, in the order CI runs them (plan 0.2 rule 6, 11.3).
 * `pnpm check:fast` stops after the static checks and the unit and component tests.
 * Stops at the first failure. When every gate passes, it records the files it checked, which
 * the Stop hook reads (ADR 0013).
 */
import { spawnSync } from 'node:child_process';

import { recordIfUnchanged, workingTreeHash } from './turn-check-lib.ts';

const fast = process.argv.includes('--fast');
const cwd = process.cwd();

function treeOrUndefined(): string | undefined {
  try {
    return workingTreeHash(cwd);
  } catch {
    return undefined; // not a git checkout: nothing to record
  }
}

const checkedTree = treeOrUndefined();

const steps: { name: string; script: string; args?: string[]; fast: boolean }[] = [
  { name: 'Types', script: 'typecheck', fast: true },
  { name: 'Lint', script: 'lint', fast: true },
  { name: 'Formatting', script: 'format:check', fast: true },
  { name: 'Message catalogues', script: 'i18n:check', fast: true },
  { name: 'Unit tests, with coverage', script: 'test:coverage', fast: true },
  { name: 'Component tests', script: 'test:component', fast: true },
  { name: 'Contract tests on the fake AI', script: 'test:contract', fast: true },
  { name: 'Evals on the fake AI', script: 'eval', fast: true },
  { name: 'Authorship of src/ai/', script: 'authorship', fast: true },
  { name: 'Storybook tests', script: 'test:storybook', fast: false },
  { name: 'Integration tests (Docker)', script: 'test:integration', fast: false },
  { name: 'Production build', script: 'build', fast: false },
  { name: 'Bundle budget', script: 'bundle:check', fast: false },
  {
    name: 'End-to-end tests',
    script: 'test:e2e',
    args: ['--project=chromium', '--project=firefox', '--project=pixel-7'],
    fast: false,
  },
  // WebKit needs system libraries that a machine may lack. Playwright's image has them.
  { name: 'End-to-end tests in WebKit (Docker)', script: 'test:e2e:webkit', fast: false },
  { name: 'Visual tests (Docker)', script: 'test:visual', fast: false },
  { name: 'Lighthouse', script: 'lighthouse', fast: false },
  { name: 'Secrets and dependency audit', script: 'security', fast: false },
];

const started = Date.now();
for (const step of steps.filter((s) => s.fast || !fast)) {
  console.log(`\n▶ ${step.name} (pnpm ${step.script})`);
  const result = spawnSync('pnpm', ['run', '--silent', step.script, ...(step.args ?? [])], {
    stdio: 'inherit',
  });
  if (result.status !== 0) {
    console.error(`\n✗ ${step.name} failed.`);
    process.exit(result.status ?? 1);
  }
}
const minutes = ((Date.now() - started) / 60_000).toFixed(1);
console.log(`\n✓ All ${fast ? 'fast ' : ''}checks passed in ${minutes} min.`);

// Record the files as checked, unless they changed while the gates ran (ADR 0013).
if (checkedTree !== undefined) recordIfUnchanged(cwd, checkedTree, fast ? 'fast' : 'full');
