/**
 * Bundle budget (plan 10.3, ADR 0017): first-load JavaScript for the explorer is at most 175 KB gzipped.
 *
 * Next.js 16 no longer prints First Load JS sizes, so this script starts the production build,
 * reads the scripts each page loads from its HTML, gzips the built files and adds them up.
 * Run `pnpm build` first.
 */
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { gzipSync } from 'node:zlib';

import { firstLoadScripts } from './bundle-lib.ts';

const PORT = 3199;
const ORIGIN = `http://localhost:${String(PORT)}`;
const BUDGETS = [
  { path: '/en', maxKb: 175 },
  { path: '/es', maxKb: 175 },
];

if (!existsSync('.next/BUILD_ID')) {
  console.error('No production build found. Run `pnpm build` first.');
  process.exit(1);
}

const server = spawn(
  process.execPath,
  ['node_modules/next/dist/bin/next', 'start', '--port', String(PORT)],
  { env: { ...process.env, AI_IMPL: 'fake' }, stdio: 'ignore' },
);

async function waitForServer(): Promise<void> {
  for (let attempt = 0; attempt < 120; attempt += 1) {
    try {
      const response = await fetch(`${ORIGIN}/en`);
      if (response.ok) return;
    } catch {
      // not listening yet
    }
    await sleep(500);
  }
  throw new Error(`The production server didn't start on port ${String(PORT)}.`);
}

function gzippedBytes(src: string): number {
  const file = join('.next', src.replace(/^\/_next\//, '').replace(/\?.*$/, ''));
  return gzipSync(readFileSync(file)).length;
}

let failed = false;
try {
  await waitForServer();
  for (const { path, maxKb } of BUDGETS) {
    const html = await (await fetch(`${ORIGIN}${path}`)).text();
    const scripts = firstLoadScripts(html);
    const totalKb = scripts.reduce((sum, src) => sum + gzippedBytes(src), 0) / 1024;
    const ok = totalKb <= maxKb;
    failed ||= !ok;
    console.log(
      `${ok ? '✓' : '✗'} ${path}: ${totalKb.toFixed(1)} KB gzipped in ${String(scripts.length)} scripts (budget ${String(maxKb)} KB)`,
    );
  }
} finally {
  server.kill();
}

process.exit(failed ? 1 : 0);
