/**
 * `pnpm retro [--since <date or ref>]`: where to look for AI-log entries nobody wrote, at the
 * end of a milestone (plan 11.6). It reads git only and prints Markdown: the files changed most
 * often, fixes to code or tests changed in the 48 hours before, and reverts. It leaves out
 * release-please and Dependabot, the changelog and lockfile, and the screenshot baselines.
 * `--since` takes a date (`2026-12-14`) or a ref (`v0.9.0`); the default is the last 7 days.
 * Release-please tags every merge, so "since the last tag" would show one commit.
 */
import { execFileSync } from 'node:child_process';

import { LOG_FORMAT, parseLog, report } from './retro-lib.ts';

const at = process.argv.indexOf('--since');
const since = at === -1 ? undefined : process.argv[at + 1];
if (at !== -1 && (since === undefined || since.startsWith('-'))) {
  console.error('Usage: pnpm retro [--since <date or ref>]');
  process.exit(1);
}

const range =
  since === undefined
    ? ['--since=7 days ago', 'HEAD']
    : /^\d{4}-\d{2}-\d{2}$/.test(since)
      ? [`--since=${since}`, 'HEAD']
      : [`${since}..HEAD`];

const output = execFileSync(
  'git',
  ['log', '--no-merges', `--format=${LOG_FORMAT}`, '--name-only', ...range],
  { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
);

console.log(report(parseLog(output), since ?? 'the last 7 days'));
