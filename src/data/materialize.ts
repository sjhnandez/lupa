import { and, count, eq, gt, lt, ne, or, sql } from 'drizzle-orm';

import type { Db } from '../db/client.ts';
import { materializedDays, transactions } from '../db/schema.ts';

import { CATALOGS } from './catalog/index.ts';
import type { DatasetId } from './catalog/types.ts';
import { addDays, datesBetween } from './generator/dates.ts';
import { GENERATOR_VERSION, generateDay } from './generator/generate.ts';

/**
 * Materialization (plan 6.6, ADR 0003): Postgres holds a rolling window of generated days, the
 * 548 days that end yesterday in the dataset's time zone. `ensureDays` brings a dataset's window
 * up to date; it runs in the Vercel build, from the daily cron and, throttled, from /api/query.
 */

export const WINDOW_DAYS = 548;
/** /api/query checks the window at most this often per instance (plan 6.6). */
export const ENSURE_INTERVAL_MS = 10 * 60_000;
const INSERT_CHUNK = 1000;

/** The calendar date at `now` in a time zone, as YYYY-MM-DD. */
export function localDate(timeZone: string, now: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/** The window at `now`: from yesterday, local to the dataset, back 547 days. */
export function windowFor(datasetId: DatasetId, now: Date): { from: string; to: string } {
  const to = addDays(localDate(CATALOGS[datasetId].dataset.timeZone, now), -1);
  return { from: addDays(to, -(WINDOW_DAYS - 1)), to };
}

export type MaterializeResult = {
  datasetId: DatasetId;
  from: string;
  to: string;
  insertedDays: number;
  insertedRows: number;
  deletedDays: number;
  /** True when days from another generator version were found and the window was rebuilt. */
  rebuilt: boolean;
};

function chunks<T>(items: readonly T[], size: number): T[][] {
  return Array.from({ length: Math.ceil(items.length / size) }, (_, i) =>
    items.slice(i * size, (i + 1) * size),
  );
}

/**
 * Brings the dataset's window up to date in one transaction, under an advisory lock per
 * dataset, so concurrent callers take turns:
 *
 * 1. If any stored day came from another generator version, every day is deleted and rebuilt:
 *    refunds and card payments recompute earlier days, so versions can't be mixed.
 * 2. Days outside the window are deleted, with their transactions.
 * 3. Missing days are generated and inserted with ON CONFLICT DO NOTHING.
 */
export async function ensureDays(
  db: Db,
  datasetId: DatasetId,
  now: Date = new Date(),
): Promise<MaterializeResult> {
  const { from, to } = windowFor(datasetId, now);
  const ofDataset = eq(materializedDays.datasetId, datasetId);
  const txnsOfDataset = eq(transactions.datasetId, datasetId);

  return db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtext(${`lupa:materialize:${datasetId}`}))`,
    );

    const [stale] = await tx
      .select({ n: count() })
      .from(materializedDays)
      .where(and(ofDataset, ne(materializedDays.generatorVersion, GENERATOR_VERSION)));
    const rebuilt = (stale?.n ?? 0) > 0;
    let deletedDays = 0;
    if (rebuilt) {
      await tx.delete(transactions).where(txnsOfDataset);
      deletedDays = (await tx.delete(materializedDays).where(ofDataset).returning()).length;
    } else {
      await tx
        .delete(transactions)
        .where(
          and(txnsOfDataset, or(lt(transactions.postedOn, from), gt(transactions.postedOn, to))),
        );
      deletedDays = (
        await tx
          .delete(materializedDays)
          .where(and(ofDataset, or(lt(materializedDays.day, from), gt(materializedDays.day, to))))
          .returning()
      ).length;
    }

    const present = new Set(
      (await tx.select({ day: materializedDays.day }).from(materializedDays).where(ofDataset)).map(
        (row) => row.day,
      ),
    );
    const missing = datesBetween(from, to).filter((day) => !present.has(day));
    const rows = missing.flatMap((day) => generateDay(datasetId, day));
    for (const chunk of chunks(rows, INSERT_CHUNK)) {
      await tx.insert(transactions).values(chunk).onConflictDoNothing();
    }
    for (const chunk of chunks(missing, INSERT_CHUNK)) {
      await tx
        .insert(materializedDays)
        .values(chunk.map((day) => ({ datasetId, day, generatorVersion: GENERATOR_VERSION })))
        .onConflictDoNothing();
    }

    return {
      datasetId,
      from,
      to,
      insertedDays: missing.length,
      insertedRows: rows.length,
      deletedDays,
      rebuilt,
    };
  });
}

const lastEnsured = new Map<DatasetId, number>();

/**
 * `ensureDays` at most once every ENSURE_INTERVAL_MS per dataset in this instance; returns null
 * when it skipped. A failed run doesn't count, so the next request tries again.
 */
export async function ensureDaysThrottled(
  db: Db,
  datasetId: DatasetId,
  now: Date = new Date(),
): Promise<MaterializeResult | null> {
  const last = lastEnsured.get(datasetId);
  if (last !== undefined && now.getTime() - last < ENSURE_INTERVAL_MS) return null;
  lastEnsured.set(datasetId, now.getTime());
  try {
    return await ensureDays(db, datasetId, now);
  } catch (error) {
    lastEnsured.delete(datasetId);
    throw error;
  }
}

/** Forgets the throttle's timestamps (tests). */
export function resetEnsureThrottle(): void {
  lastEnsured.clear();
}
