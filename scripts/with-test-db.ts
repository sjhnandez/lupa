/**
 * Runs a command with a throwaway Postgres that holds the demo data, as `node scripts/with-test-db.ts
 * <command> [arguments]`. The data is as of LUPA_TODAY, which defaults to the date the end-to-end,
 * visual and Lighthouse runs share, with made-up usage for /stats. They start the app through this, so they
 * need no database of their own and always see the same numbers. Needs Docker.
 *
 * The container goes away with the command. If this process is killed first, Testcontainers' own
 * cleaner removes it.
 */
import { spawn } from 'node:child_process';

import { createDb } from '../src/db/client.ts';
import { deployDatabase } from '../src/db/deploy.ts';
import { appClock } from '../src/server/clock.ts';
import { startPostgres } from '../test/helpers/postgres.ts';
import { seedUsage } from '../test/helpers/seed-usage.ts';

const [command, ...args] = process.argv.slice(2);
if (command === undefined) throw new Error('Usage: node scripts/with-test-db.ts <command> [args]');

const dated = {
  ...process.env,
  LUPA_TODAY: process.env.LUPA_TODAY ?? '2026-11-18',
  LUPA_ALLOW_TODAY_OVERRIDE: '1',
};
const database = await startPostgres();
let status = 1;
try {
  await deployDatabase(database.url, undefined, appClock(dated));
  const { db, pool } = createDb(database.url, { max: 1 });
  await seedUsage(db);
  await pool.end();
  console.log(`✓ Test database ready, with the data as of ${dated.LUPA_TODAY}.`);

  const child = spawn(command, args, {
    stdio: 'inherit',
    env: { ...dated, DATABASE_URL: database.url, DATABASE_URL_UNPOOLED: database.url },
  });
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => child.kill(signal));
  status = await new Promise<number>((resolve, reject) => {
    child.on('error', reject);
    child.on('exit', (code) => {
      resolve(code ?? 1);
    });
  });
} finally {
  await database.stop();
}
process.exit(status);
