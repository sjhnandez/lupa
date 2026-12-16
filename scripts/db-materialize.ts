/**
 * `pnpm db:materialize`: brings both datasets' rolling windows up to date (plan 6.6). Locally it
 * uses the Docker database unless .env.local sets DATABASE_URL. Run `pnpm db:migrate` and
 * `pnpm db:seed` first.
 */
import { DATASET_IDS } from '../src/data/catalog/index.ts';
import { ensureDays } from '../src/data/materialize.ts';
import { createDb } from '../src/db/client.ts';
import { databaseUrl } from '../src/db/url.ts';
import { appClock } from '../src/server/clock.ts';

const { db, pool } = createDb(databaseUrl('unpooled'), { max: 1 });
try {
  for (const datasetId of DATASET_IDS) {
    const m = await ensureDays(db, datasetId, appClock());
    console.log(
      `✓ ${datasetId}: ${m.from} to ${m.to}; inserted ${String(m.insertedDays)} days (${String(m.insertedRows)} transactions), deleted ${String(m.deletedDays)}${m.rebuilt ? ', rebuilt' : ''}.`,
    );
  }
} finally {
  await pool.end();
}
