/** The local Postgres from docker-compose.yml (`pnpm db:up`). Its password guards nothing remote. */
export const LOCAL_DATABASE_URL = 'postgres://lupa:lupa-local-only@localhost:5432/lupa';

/**
 * The connection string to use. On Vercel, Neon's integration provides DATABASE_URL (pooled, for
 * the app) and DATABASE_URL_UNPOOLED (direct, for migrations); a missing one is an error there.
 * Elsewhere they fall back to the local Docker database.
 */
export function databaseUrl(
  kind: 'pooled' | 'unpooled' = 'pooled',
  env: Record<string, string | undefined> = process.env,
): string {
  const url =
    kind === 'unpooled' ? env.DATABASE_URL_UNPOOLED || env.DATABASE_URL : env.DATABASE_URL;
  if (url) return url;
  if (env.VERCEL) {
    throw new Error(
      `${kind === 'unpooled' ? 'DATABASE_URL_UNPOOLED' : 'DATABASE_URL'} is not set. On Vercel it comes from the Neon integration.`,
    );
  }
  return LOCAL_DATABASE_URL;
}
