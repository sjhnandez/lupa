import { lt, sql } from 'drizzle-orm';

import type { Db } from './client.ts';
import { aiCache, aiRequests, rateLimits } from './schema.ts';

/** How long the bookkeeping tables keep rows (plan 6.5, 11.3). */
export const RETENTION = { aiRequestsDays: 30, rateLimitDays: 2 } as const;

const DAY_MS = 86_400_000;

/** YYYYMMDD in UTC, the date part of a rate-limit bucket (`h:2026121410`, `d:20261214`). */
function bucketDate(at: Date): string {
  return at.toISOString().slice(0, 10).replaceAll('-', '');
}

export type RetentionResult = { aiRequests: number; aiCache: number; rateLimits: number };

/**
 * Deletes AI request logs older than 30 days, expired cache entries, and rate-limit buckets
 * from before the day before yesterday (UTC). The daily cron runs it.
 */
export async function applyRetention(db: Db, now: Date = new Date()): Promise<RetentionResult> {
  const requests = await db
    .delete(aiRequests)
    .where(lt(aiRequests.createdAt, new Date(now.getTime() - RETENTION.aiRequestsDays * DAY_MS)))
    .returning({ id: aiRequests.id });
  const cache = await db
    .delete(aiCache)
    .where(lt(aiCache.expiresAt, now))
    .returning({ key: aiCache.key });
  const oldest = bucketDate(new Date(now.getTime() - RETENTION.rateLimitDays * DAY_MS));
  const limits = await db
    .delete(rateLimits)
    .where(sql`substring(${rateLimits.bucket} from 3 for 8) < ${oldest}`)
    .returning({ key: rateLimits.key });
  return { aiRequests: requests.length, aiCache: cache.length, rateLimits: limits.length };
}
