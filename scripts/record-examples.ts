/**
 * `pnpm examples:record`: asks the AI module the 48 example questions (plan 4.7). On its own it tries the
 * fake and writes nothing.
 *
 * `pnpm examples:record --real [--model claude-sonnet-5-5]` asks src/ai/ with the key in .env.local, and
 * writes the right answers to data/examples/recordings.json, to be committed. That calls the Claude API
 * and costs up to a dollar or two, so it is the maintainer's to run. Only this mode reads .env.local.
 *
 * Both need Docker: scripts/with-test-db.ts gives them a database to look merchants up in.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import { runnerImport } from 'vite';

import { PRICES } from '../src/core/pricing.ts';

const { values } = parseArgs({
  // pnpm passes a "--" along when there is one.
  args: process.argv.slice(2).filter((arg) => arg !== '--'),
  options: {
    real: { type: 'boolean', default: false },
    model: { type: 'string', default: 'claude-opus-5-5' },
  },
});
if (!Object.hasOwn(PRICES, values.model)) {
  console.error(`--model must be one of ${Object.keys(PRICES).join(', ')}.`);
  process.exit(1);
}
if (values.real) {
  if (!existsSync('.env.local')) {
    console.error('--real needs the API key in .env.local, and there is no such file here.');
    process.exit(1);
  }
  process.loadEnvFile('.env.local'); // what is already set stays, such as DATABASE_URL
}

const root = join(import.meta.dirname, '..');
const { module } = await runnerImport<typeof import('./record-examples-lib.ts')>(
  join(root, 'scripts', 'record-examples-lib.ts'),
  { root, configFile: false, logLevel: 'error', resolve: { alias: { '@': join(root, 'src') } } },
);
process.exit(await module.main({ real: values.real, model: values.model as keyof typeof PRICES }));
