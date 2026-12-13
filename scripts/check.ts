/**
 * `pnpm check`: every local gate, in the order CI runs them (plan 0.2 rule 6, 11.3).
 * `pnpm check:fast` stops after the static checks and the unit and component tests.
 * Stops at the first failure.
 */
import { spawnSync } from 'node:child_process';

const fast = process.argv.includes('--fast');

const steps: { name: string; script: string; fast: boolean }[] = [
  { name: 'Types', script: 'typecheck', fast: true },
  { name: 'Lint', script: 'lint', fast: true },
  { name: 'Formatting', script: 'format:check', fast: true },
  { name: 'Message catalogues', script: 'i18n:check', fast: true },
  { name: 'Unit tests, with coverage', script: 'test:coverage', fast: true },
  { name: 'Component tests', script: 'test:component', fast: true },
  { name: 'Authorship of src/ai/', script: 'authorship', fast: true },
  { name: 'Storybook tests', script: 'test:storybook', fast: false },
  { name: 'Integration tests (Docker)', script: 'test:integration', fast: false },
  { name: 'Production build', script: 'build', fast: false },
  { name: 'Bundle budget', script: 'bundle:check', fast: false },
  { name: 'End-to-end tests', script: 'test:e2e', fast: false },
  { name: 'Visual tests (Docker)', script: 'test:visual', fast: false },
  { name: 'Lighthouse', script: 'lighthouse', fast: false },
  { name: 'Secrets and dependency audit', script: 'security', fast: false },
];

const started = Date.now();
for (const step of steps.filter((s) => s.fast || !fast)) {
  console.log(`\n▶ ${step.name} (pnpm ${step.script})`);
  const result = spawnSync('pnpm', ['run', '--silent', step.script], { stdio: 'inherit' });
  if (result.status !== 0) {
    console.error(`\n✗ ${step.name} failed.`);
    process.exit(result.status ?? 1);
  }
}
const minutes = ((Date.now() - started) / 60_000).toFixed(1);
console.log(`\n✓ All ${fast ? 'fast ' : ''}checks passed in ${minutes} min.`);
