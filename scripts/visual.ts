/**
 * Visual tests run inside the official Playwright image (plan 10.1), so local baselines match CI
 * pixel for pixel. The project is mounted at the same path, and the server is the production
 * build: run `pnpm build` first. Pass --update to rewrite the baselines.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { userInfo } from 'node:os';

const { version } = JSON.parse(
  readFileSync('node_modules/@playwright/test/package.json', 'utf8'),
) as { version: string };
const image = `mcr.microsoft.com/playwright:v${version}-noble`;
const cwd = process.cwd();
const { uid, gid } = userInfo();

const args = [
  'run',
  '--rm',
  '--ipc=host',
  `--user=${String(uid)}:${String(gid)}`,
  '--env=HOME=/tmp',
  '--env=NEXT_TELEMETRY_DISABLED=1',
  ...(process.env.CI ? ['--env=CI=1'] : []),
  `--volume=${cwd}:${cwd}`,
  `--workdir=${cwd}`,
  image,
  'node',
  'node_modules/@playwright/test/cli.js',
  'test',
  '--config=playwright.visual.config.ts',
  ...(process.argv.includes('--update') ? ['--update-snapshots'] : []),
];

console.log(`Running visual tests in ${image}`);
const result = spawnSync('docker', args, { stdio: 'inherit' });
process.exit(result.status ?? 1);
