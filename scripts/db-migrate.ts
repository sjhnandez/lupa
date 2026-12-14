/**
 * `pnpm db:migrate`: applies pending migrations over the unpooled connection (ADR 0004).
 * Locally it uses the Docker database unless .env.local sets DATABASE_URL. Vercel builds run
 * scripts/db-deploy.ts instead, which adds the preview check.
 */
import { runMigrations } from '../src/db/migrate.ts';
import { databaseUrl } from '../src/db/url.ts';

await runMigrations(databaseUrl('unpooled'));
console.log('✓ Migrations applied.');
