/**
 * `pnpm readme:evals`: writes the results of evals/reports/latest.json into the README. Run it whenever a new
 * report becomes the latest one; scripts/readme-lib.test.ts fails until then.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { format, resolveConfig } from 'prettier';
import { runnerImport } from 'vite';

const root = join(import.meta.dirname, '..');
const alias = { '@': join(root, 'src') };
const options = { root, configFile: false, logLevel: 'error', resolve: { alias } } as const;
const [lib, latest] = await Promise.all([
  runnerImport<typeof import('./readme-lib.ts')>(join(root, 'scripts', 'readme-lib.ts'), options),
  runnerImport<typeof import('../src/server/latest-report.ts')>(
    join(root, 'src', 'server', 'latest-report.ts'),
    options,
  ),
]);

const file = join(root, 'README.md');
const section = lib.module.evalSection(latest.module.latestReport());
const text = lib.module.withEvals(await readFile(file, 'utf8'), section);
await writeFile(file, await format(text, { ...(await resolveConfig(file)), parser: 'markdown' }));
console.log('✓ The README has the results of evals/reports/latest.json.');
