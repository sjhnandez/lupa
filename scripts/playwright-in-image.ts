/**
 * Runs Playwright inside its official image, as `node scripts/playwright-in-image.ts [playwright test's
 * options]`. The screenshots need it, so that local baselines match CI pixel for pixel (plan 10.1). So does
 * WebKit on a machine that lacks its system libraries. The project is mounted at the same path, and
 * the server is the production build: run `pnpm build` first.
 *
 * Run it through scripts/with-test-db.ts, since there is no Docker inside the image. That
 * database's port is on this machine, which a container reaches as host.docker.internal.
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
if (!process.env.DATABASE_URL) {
  throw new Error('Run this through `pnpm test:visual` or `pnpm test:e2e:webkit`.');
}
const database = new URL(process.env.DATABASE_URL);
database.hostname = 'host.docker.internal';

const args = [
  'run',
  '--rm',
  '--init',
  '--ipc=host',
  `--user=${String(uid)}:${String(gid)}`,
  '--env=HOME=/tmp',
  '--env=NEXT_TELEMETRY_DISABLED=1',
  '--env=LUPA_PLAYWRIGHT_IMAGE=1',
  '--add-host=host.docker.internal:host-gateway',
  `--env=DATABASE_URL=${database.href}`,
  ...(process.env.CI ? ['--env=CI=1'] : []),
  `--volume=${cwd}:${cwd}`,
  `--workdir=${cwd}`,
  image,
  'node',
  'node_modules/@playwright/test/cli.js',
  'test',
  // pnpm passes a "--" along when there is one.
  ...process.argv.slice(2).filter((arg) => arg !== '--'),
];

console.log(`Running Playwright in ${image}`);
const result = spawnSync('docker', args, { stdio: 'inherit' });
process.exit(result.status ?? 1);
