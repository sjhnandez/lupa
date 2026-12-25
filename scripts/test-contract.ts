/**
 * `pnpm test:contract`: the contract tests (plan 10.1) on the fake, as CI runs them.
 *
 * `pnpm test:contract --real [--model deepseek-v4-pro]` runs them on src/ai/ with the key in .env.local.
 * That calls the DeepSeek API and costs a few cents, so it is the maintainer's to run. Only this mode reads
 * .env.local.
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { parseArgs } from 'node:util';

const { values } = parseArgs({
  // pnpm passes a "--" along when there is one.
  args: process.argv.slice(2).filter((arg) => arg !== '--'),
  options: { real: { type: 'boolean', default: false }, model: { type: 'string' } },
});
if (values.model !== undefined && !values.real) {
  console.error('--model needs --real: the fake calls no model.');
  process.exit(1);
}
if (values.real) {
  if (!existsSync('.env.local')) {
    console.error('--real needs the API key in .env.local, and there is no such file here.');
    process.exit(1);
  }
  process.loadEnvFile('.env.local');
}

const { status } = spawnSync('pnpm', ['exec', 'vitest', 'run', '--project', 'contract'], {
  stdio: 'inherit',
  env: {
    ...process.env,
    AI_CONTRACT: values.real ? 'real' : 'fake',
    ...(values.model === undefined ? {} : { AI_CONTRACT_MODEL: values.model }),
  },
});
process.exit(status ?? 1);
