import { and, asc, eq, gt, inArray, lt, sql } from 'drizzle-orm';

import type { Db } from './client.ts';
import { aiBudget } from './schema.ts';

/**
 * The AI budget (plan 7.8, ADR 0008): one row a day and one a month, in UTC, each with a cap. Money is
 * reserved in both before a call and settled at the real cost after it, so calls that run side by side
 * can't each spend the same last cents.
 *
 * Every transaction locks the month before the day, which keeps two of them from waiting for each other.
 */

export type Caps = { dayUsd: number; monthUsd: number };

export type Reservation = { day: string; month: string; usd: number };

/** `2026-12-14`, and `2026-12` for its month. */
export function budgetPeriods(now: Date): { day: string; month: string } {
  const day = now.toISOString().slice(0, 10);
  return { day, month: day.slice(0, 7) };
}

/** The ledger's numeric(12, 6) as whole millionths, which add up exactly. */
const micros = (usd: string | number) => Math.round(Number(usd) * 1_000_000);
const decimal = (usd: number) => usd.toFixed(6);

type Transaction = Parameters<Parameters<Db['transaction']>[0]>[0];

/** Both rows, locked until the transaction ends. */
async function lock(tx: Transaction, { day, month }: { day: string; month: string }) {
  return tx
    .select()
    .from(aiBudget)
    .where(inArray(aiBudget.period, [month, day]))
    .orderBy(asc(aiBudget.period)) // "2026-12" sorts before "2026-12-14"
    .for('update');
}

/** The period without room for another `usd`. When neither has any, the month: the wait is longer. */
function exhausted(
  rows: readonly (typeof aiBudget.$inferSelect)[],
  { day, month }: { day: string; month: string },
  usd: number,
  caps: Caps,
): 'day' | 'month' | null {
  const fits = (period: string, cap: number) => {
    const row = rows.find((each) => each.period === period);
    const taken = row ? micros(row.reservedUsd) + micros(row.spentUsd) : 0;
    return taken + micros(usd) <= micros(cap);
  };
  if (!fits(month, caps.monthUsd)) return 'month';
  return fits(day, caps.dayUsd) ? null : 'day';
}

/** Sets `usd` aside in the day and the month, or says which of them has no room. */
export async function reserveBudget(
  db: Db,
  usd: number,
  caps: Caps,
  now: Date,
): Promise<{ ok: true; reservation: Reservation } | { ok: false; exhausted: 'day' | 'month' }> {
  const { day, month } = budgetPeriods(now);
  return db.transaction(async (tx) => {
    await tx
      .insert(aiBudget)
      .values([
        { period: month, capUsd: decimal(caps.monthUsd) },
        { period: day, capUsd: decimal(caps.dayUsd) },
      ])
      .onConflictDoNothing();
    const full = exhausted(await lock(tx, { day, month }), { day, month }, usd, caps);
    if (full) return { ok: false, exhausted: full };

    for (const [period, cap] of [
      [month, caps.monthUsd],
      [day, caps.dayUsd],
    ] as const) {
      await tx
        .update(aiBudget)
        // The cap may have changed since the row was made.
        .set({ capUsd: decimal(cap), reservedUsd: sql`${aiBudget.reservedUsd} + ${decimal(usd)}` })
        .where(eq(aiBudget.period, period));
    }
    return { ok: true, reservation: { day, month, usd } };
  });
}

/**
 * Turns a reservation into what the calls really cost, in the periods it was made in, even if midnight
 * has passed. That can be more than was reserved, and then the next reservation finds less room.
 */
export async function settleBudget(
  db: Db,
  { day, month, usd }: Reservation,
  costUsd: number,
): Promise<void> {
  await db.transaction(async (tx) => {
    await lock(tx, { day, month });
    await tx
      .update(aiBudget)
      .set({
        reservedUsd: sql`greatest(${aiBudget.reservedUsd} - ${decimal(usd)}, 0)`,
        spentUsd: sql`${aiBudget.spentUsd} + ${decimal(costUsd)}`,
      })
      .where(inArray(aiBudget.period, [month, day]));
  });
}

/**
 * Counts what is still reserved on past days as spent. A request that died between reserving and settling
 * leaves its reservation behind, and nobody knows what it cost. The daily cron runs this six hours into
 * the day, long after the last request of the day before.
 */
export async function closeBudgetDays(db: Db, now: Date = new Date()): Promise<{ closed: number }> {
  const { day: today } = budgetPeriods(now);
  const open = await db
    .select({ day: aiBudget.period, reservedUsd: aiBudget.reservedUsd })
    .from(aiBudget)
    .where(
      and(
        sql`length(${aiBudget.period}) = 10`,
        lt(aiBudget.period, today),
        gt(aiBudget.reservedUsd, '0'),
      ),
    );
  for (const { day, reservedUsd } of open) {
    const usd = Number(reservedUsd);
    await settleBudget(db, { day, month: day.slice(0, 7), usd }, usd);
  }
  return { closed: open.length };
}

/** The period with no room for another `usd` now, or null. Reserves nothing. */
export async function exhaustedBudget(
  db: Db,
  usd: number,
  caps: Caps,
  now: Date,
): Promise<'day' | 'month' | null> {
  const periods = budgetPeriods(now);
  const rows = await db
    .select()
    .from(aiBudget)
    .where(inArray(aiBudget.period, [periods.month, periods.day]));
  return exhausted(rows, periods, usd, caps);
}
