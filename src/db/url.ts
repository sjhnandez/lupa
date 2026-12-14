/** The local Postgres from docker-compose.yml (`pnpm db:up`). Its password guards nothing remote. */
export const LOCAL_DATABASE_URL = 'postgres://lupa:lupa-local-only@localhost:5432/lupa';

/**
 * The connection string to use. On Vercel, Neon's integration provides DATABASE_URL (pooled, for
 * the app) and DATABASE_URL_UNPOOLED (direct, for migrations), and each kind requires its own
 * variable. Elsewhere, unpooled falls back to DATABASE_URL, and both fall back to the local
 * Docker database.
 */
export function databaseUrl(
  kind: 'pooled' | 'unpooled' = 'pooled',
  env: Record<string, string | undefined> = process.env,
): string {
  const name = kind === 'unpooled' ? 'DATABASE_URL_UNPOOLED' : 'DATABASE_URL';
  if (env.VERCEL) {
    const url = env[name];
    if (url) return url;
    throw new Error(`${name} is not set. On Vercel it comes from the Neon integration.`);
  }
  return (
    (kind === 'unpooled' ? env.DATABASE_URL_UNPOOLED : '') || env.DATABASE_URL || LOCAL_DATABASE_URL
  );
}

/**
 * The host of a connection string, lowercased, with Neon's `-pooler` suffix taken off the
 * endpoint id, so the pooled and direct URLs of one branch give the same host.
 */
export function databaseHost(connectionString: string): string {
  const [endpoint = '', ...rest] = new URL(connectionString).hostname.toLowerCase().split('.');
  return [endpoint.replace(/-pooler$/, ''), ...rest].join('.');
}
