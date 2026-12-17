import { sql } from 'drizzle-orm';

import type { Db } from './client.ts';
import { rateLimits } from './schema.ts';

/** One counter: whose, in which hour or day, and how far it may go. */
export type Counter = { key: string; bucket: string; limit: number };

class OverLimit extends Error {
  readonly over: Counter[];
  constructor(over: Counter[]) {
    super('over the limit');
    this.over = over;
  }
}

/**
 * Adds one to every counter, or to none when that would take any of them over its limit. Returns the ones
 * that are full. Requests that share a counter go one at a time, so the limit holds however many come at
 * once. List the counters that the most requests share last: each stays locked until the end.
 */
export async function countRequest(db: Db, counters: readonly Counter[]): Promise<Counter[]> {
  try {
    await db.transaction(async (tx) => {
      const counts = await tx
        .insert(rateLimits)
        .values(counters.map(({ key, bucket }) => ({ key, bucket, count: 1 })))
        .onConflictDoUpdate({
          target: [rateLimits.key, rateLimits.bucket],
          set: { count: sql`${rateLimits.count} + 1` },
        })
        .returning();
      const over = counters.filter(({ key, bucket, limit }) =>
        counts.some((row) => row.key === key && row.bucket === bucket && row.count > limit),
      );
      if (over.length > 0) throw new OverLimit(over); // rolls every counter back
    });
    return [];
  } catch (error) {
    if (error instanceof OverLimit) return error.over;
    throw error;
  }
}
