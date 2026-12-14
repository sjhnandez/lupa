/**
 * The database steps of `vercel-build`: on a build that isn't production, a check that the
 * database isn't production's; then migrations, the seed and, on production, recording the
 * database host (ADR 0004). Locally, use `pnpm db:migrate` and `pnpm db:seed`.
 */
import { deployDatabase } from '../src/db/deploy.ts';
import { databaseUrl } from '../src/db/url.ts';

const counts = await deployDatabase(databaseUrl('unpooled'), process.env.VERCEL_ENV);
console.log(
  `✓ Migrated, and seeded ${String(counts.datasets)} datasets, ${String(counts.accounts)} accounts, ${String(counts.categories)} categories and ${String(counts.merchants)} merchants (${process.env.VERCEL_ENV ?? 'no VERCEL_ENV'}).`,
);
