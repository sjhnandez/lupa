import { and, eq, gt, inArray, lt, sql } from 'drizzle-orm';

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

export type Clock = () => Date;
const systemClock: Clock = () => new Date();

/** The calendar date at `now` in a time zone, as YYYY-MM-DD, built from the formatter's parts. */
export function localDate(timeZone: string, now: Date): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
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
  /** True when days from an older generator version were found and the window was rebuilt. */
  rebuilt: boolean;
  /**
   * Why nothing was written: the stored window is ahead of this caller's clock, or was written
   * by a newer generator version (an older deployment must not roll it back).
   */
  skipped: 'newer-window' | 'newer-version' | null;
};

function chunks<T>(items: readonly T[], size: number): T[][] {
  return Array.from({ length: Math.ceil(items.length / size) }, (_, i) =>
    items.slice(i * size, (i + 1) * size),
  );
}

/**
 * Brings the dataset's window up to date in one transaction, under an advisory lock per
 * dataset, so concurrent callers take turns. The clock is read after the lock is held, so a
 * caller that waited can't move the window back. Then:
 *
 * 1. If a stored day is newer than this caller's window, or came from a newer generator
 *    version, it writes nothing.
 * 2. If a stored day came from an older generator version, every day is deleted and rebuilt:
 *    refunds and card payments recompute earlier days, so versions can't be mixed.
 * 3. Days before the window are deleted, with their transactions.
 * 4. Missing days are generated and inserted, after deleting any transactions left on them.
 */
export async function ensureDays(
  db: Db,
  datasetId: DatasetId,
  clock: Clock = systemClock,
): Promise<MaterializeResult> {
  const ofDataset = eq(materializedDays.datasetId, datasetId);
  const txnsOfDataset = eq(transactions.datasetId, datasetId);

  return db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtext(${`lupa:materialize:${datasetId}`}))`,
    );
    const { from, to } = windowFor(datasetId, clock());
    const result: MaterializeResult = {
      datasetId,
      from,
      to,
      insertedDays: 0,
      insertedRows: 0,
      deletedDays: 0,
      rebuilt: false,
      skipped: null,
    };

    const [state] = await tx
      .select({
        last: sql<string | null>`max(${materializedDays.day})::text`,
        oldest: sql<number | null>`min(${materializedDays.generatorVersion})`,
        newest: sql<number | null>`max(${materializedDays.generatorVersion})`,
      })
      .from(materializedDays)
      .where(ofDataset);
    if (state?.newest != null && state.newest > GENERATOR_VERSION) {
      return { ...result, skipped: 'newer-version' };
    }
    if (state?.last != null && state.last > to) return { ...result, skipped: 'newer-window' };

    if (state?.oldest != null && state.oldest < GENERATOR_VERSION) {
      await tx.delete(transactions).where(txnsOfDataset);
      result.deletedDays = (await tx.delete(materializedDays).where(ofDataset).returning()).length;
      result.rebuilt = true;
    } else {
      await tx.delete(transactions).where(and(txnsOfDataset, lt(transactions.postedOn, from)));
      result.deletedDays = (
        await tx
          .delete(materializedDays)
          .where(and(ofDataset, lt(materializedDays.day, from)))
          .returning()
      ).length;
    }

    const present = new Set(
      (
        await tx
          .select({ day: materializedDays.day })
          .from(materializedDays)
          .where(and(ofDataset, gt(materializedDays.day, addDays(from, -1))))
      ).map((row) => row.day),
    );
    const missing = datesBetween(from, to).filter((day) => !present.has(day));
    for (const days of chunks(missing, INSERT_CHUNK)) {
      // Rows left on a day with no materialized_days entry are orphans: replace them.
      await tx.delete(transactions).where(and(txnsOfDataset, inArray(transactions.postedOn, days)));
    }
    const rows = missing.flatMap((day) => generateDay(datasetId, day));
    for (const chunk of chunks(rows, INSERT_CHUNK)) {
      const inserted = await tx
        .insert(transactions)
        .values(chunk)
        .onConflictDoNothing()
        .returning({ id: transactions.id });
      result.insertedRows += inserted.length;
    }
    for (const chunk of chunks(missing, INSERT_CHUNK)) {
      const inserted = await tx
        .insert(materializedDays)
        .values(chunk.map((day) => ({ datasetId, day, generatorVersion: GENERATOR_VERSION })))
        .onConflictDoNothing()
        .returning({ day: materializedDays.day });
      result.insertedDays += inserted.length;
    }
    return result;
  });
}

type ThrottleState = { at: number; to: string };
const lastEnsured = new Map<DatasetId, ThrottleState>();
const inFlight = new Map<DatasetId, Promise<MaterializeResult>>();

/**
 * `ensureDays` for /api/query: at most once every ENSURE_INTERVAL_MS per dataset in this
 * instance, but always when the window has moved (local midnight) since the last run. Callers
 * that arrive during a run wait for it. Returns null when it skipped. Only a successful run is
 * remembered, so after a failure the next request tries again.
 */
export async function ensureDaysThrottled(
  db: Db,
  datasetId: DatasetId,
  clock: Clock = systemClock,
): Promise<MaterializeResult | null> {
  const running = inFlight.get(datasetId);
  if (running) return running;
  const now = clock();
  const last = lastEnsured.get(datasetId);
  if (
    last !== undefined &&
    now.getTime() - last.at < ENSURE_INTERVAL_MS &&
    windowFor(datasetId, now).to === last.to
  ) {
    return null;
  }
  const run = ensureDays(db, datasetId, clock);
  inFlight.set(datasetId, run);
  try {
    const result = await run;
    lastEnsured.set(datasetId, { at: now.getTime(), to: result.to });
    return result;
  } finally {
    inFlight.delete(datasetId);
  }
}

/** Forgets the throttle's state (tests). */
export function resetEnsureThrottle(): void {
  lastEnsured.clear();
  inFlight.clear();
}
