import { and, eq, gt } from 'drizzle-orm';

import type { Db } from './client.ts';
import { aiCache } from './schema.ts';

/** Plan 7.8: an answer is reused for a day. */
export const CACHE_HOURS = 24;

/** What is stored under a key and hasn't expired, or null. The caller checks its shape. */
export async function readAiCache(db: Db, key: string, now: Date): Promise<unknown> {
  const [row] = await db
    .select({ payload: aiCache.payload })
    .from(aiCache)
    .where(and(eq(aiCache.key, key), gt(aiCache.expiresAt, now)));
  return row?.payload ?? null;
}

export async function writeAiCache(
  db: Db,
  { key, route, payload }: { key: string; route: string; payload: unknown },
  now: Date,
): Promise<void> {
  const row = {
    route,
    payload,
    createdAt: now,
    expiresAt: new Date(now.getTime() + CACHE_HOURS * 3_600_000),
  };
  await db
    .insert(aiCache)
    .values({ key, ...row })
    .onConflictDoUpdate({ target: aiCache.key, set: row });
}
