/**
 * `pnpm eval`: asks the AI module the cases in evals/cases/ and grades the answers (plan 9). On its own it
 * asks the fake, which costs nothing and has to be right about everything.
 *
 * `pnpm eval --impl real` asks src/ai/ with the key in .env.local, prints what that should cost, and
 * refuses to start above --max-cost. It needs Docker, for a database to look merchants up in, and writes its
 * report to evals/reports/. It calls the DeepSeek API, so it is the maintainer's to run. Only this mode reads
 * .env.local.
 */
import { join } from 'node:path';

import { runnerImport } from 'vite';

const root = join(import.meta.dirname, '..');
const { module } = await runnerImport<typeof import('./eval-lib.ts')>(
  join(root, 'scripts', 'eval-lib.ts'),
  { root, configFile: false, logLevel: 'error', resolve: { alias: { '@': join(root, 'src') } } },
);
process.exit(await module.command(process.argv.slice(2)));
