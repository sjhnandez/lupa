/**
 * `pnpm db:migrate`: applies pending migrations over the unpooled connection (ADR 0004).
 * Locally it uses the Docker database unless .env.local sets DATABASE_URL; on Vercel the build
 * runs it before `next build`.
 */
import { runMigrations } from '../src/db/migrate.ts';
import { databaseUrl } from '../src/db/url.ts';

await runMigrations(databaseUrl('unpooled'));
console.log('✓ Migrations applied.');
