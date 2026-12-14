/**
 * The database steps of `vercel-build`: on a build that isn't production, a check that the
 * database isn't production's; then migrations, the seed, materialization and, on production,
 * recording the database host (ADR 0003, 0004). Locally, use `pnpm db:migrate`, `pnpm db:seed`
 * and `pnpm db:materialize`.
 */
import { deployDatabase } from '../src/db/deploy.ts';
import { databaseUrl } from '../src/db/url.ts';

const { seed, materialized } = await deployDatabase(
  databaseUrl('unpooled'),
  process.env.VERCEL_ENV,
);
console.log(
  `✓ Migrated, and seeded ${String(seed.datasets)} datasets, ${String(seed.accounts)} accounts, ${String(seed.categories)} categories and ${String(seed.merchants)} merchants (${process.env.VERCEL_ENV ?? 'no VERCEL_ENV'}).`,
);
for (const m of materialized) {
  console.log(
    `✓ ${m.datasetId}: ${m.from} to ${m.to}; inserted ${String(m.insertedDays)} days (${String(m.insertedRows)} transactions), deleted ${String(m.deletedDays)}${m.rebuilt ? ', rebuilt for a new generator version' : ''}.`,
  );
}
