import { sql } from 'drizzle-orm';

import { DATASET_IDS } from '../data/catalog/index.ts';
import { ensureDays, type Clock, type MaterializeResult } from '../data/materialize.ts';

import { createDb, type Db } from './client.ts';
import { runMigrations } from './migrate.ts';
import { deployTarget } from './schema.ts';
import { seedCatalog, type SeedCounts } from './seed.ts';
import { databaseHost } from './url.ts';

/** A build that isn't production reached the database production builds migrate. */
export class ProductionDatabaseError extends Error {
  constructor(host: string) {
    super(
      `This build isn't production, but its database (${host}) is the one production builds ` +
        'migrate, so it stops before changing anything. Neon gives each preview its own ' +
        "branch and didn't here, probably because the Free plan's 10 branches are used up. " +
        'Delete old preview deployments in Vercel (that deletes their branches), then redeploy.',
    );
    this.name = 'ProductionDatabaseError';
  }
}

/** The host the last production build recorded, or undefined if none has yet. */
export async function recordedProductionHost(db: Db): Promise<string | undefined> {
  const { rows } = await db.execute<{ exists: boolean }>(
    sql`SELECT to_regclass('public.deploy_target') IS NOT NULL AS exists`,
  );
  if (!rows[0]?.exists) return undefined;
  const [row] = await db.select({ host: deployTarget.productionHost }).from(deployTarget);
  return row?.host;
}

export async function recordProductionHost(db: Db, host: string): Promise<void> {
  await db
    .insert(deployTarget)
    .values({ productionHost: host })
    .onConflictDoUpdate({
      target: deployTarget.id,
      set: { productionHost: host, recordedAt: sql`now()` },
    });
}

/**
 * The database steps of a Vercel build (`vercel-build`, ADR 0004). A build that isn't production
 * first checks it isn't on production's database: Neon branches previews from main, deployment
 * by deployment, and if it can't create one the deployment may get main's variables. Then the
 * migrations, the seed and materialization run, and a production build records its host for
 * later previews.
 */
export async function deployDatabase(
  connectionString: string,
  vercelEnv: string | undefined,
  clock: Clock = () => new Date(),
): Promise<{ seed: SeedCounts; materialized: MaterializeResult[] }> {
  const host = databaseHost(connectionString);
  const production = vercelEnv === 'production';
  const { db, pool } = createDb(connectionString, { max: 1 });
  try {
    if (!production && (await recordedProductionHost(db)) === host) {
      throw new ProductionDatabaseError(host);
    }
    await runMigrations(connectionString);
    const seed = await seedCatalog(db);
    const materialized: MaterializeResult[] = [];
    for (const datasetId of DATASET_IDS) materialized.push(await ensureDays(db, datasetId, clock));
    if (production) await recordProductionHost(db, host);
    return { seed, materialized };
  } finally {
    await pool.end();
  }
}
