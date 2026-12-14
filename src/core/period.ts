import { addDays, daysBetween, daysInMonth, formatDate, parseDate, weekday } from './dates.ts';
import type { Period } from './spec.ts';

/**
 * Period resolution (plan 5, 7.4): a spec's period as inclusive local dates. Pure: `today` is the
 * dataset's local date, passed in by the caller and never read from the clock here. Data runs
 * through yesterday, but periods may include today (and, unclipped, the rest of the current
 * unit), so totals count what exists so far.
 */

export type PeriodContext = {
  /** The dataset's local date, YYYY-MM-DD. */
  today: string;
  /** Weeks start on Sunday in `us` and Monday in `co` (plan 6.1). */
  weekStart: 'sun' | 'mon';
};

export type DateRange = { from: string; to: string };

type Unit = 'day' | 'week' | 'month' | 'quarter' | 'year';

/** The first day of the unit that contains `date`. */
function unitStart(date: string, unit: Unit, weekStart: 'sun' | 'mon'): string {
  const { year, month } = parseDate(date);
  switch (unit) {
    case 'day':
      return date;
    case 'week': {
      const first = weekStart === 'sun' ? 0 : 1;
      return addDays(date, -((weekday(date) - first + 7) % 7));
    }
    case 'month':
      return formatDate({ year, month, day: 1 });
    case 'quarter':
      return formatDate({ year, month: month - ((month - 1) % 3), day: 1 });
    case 'year':
      return formatDate({ year, month: 1, day: 1 });
  }
}

/** The first day of the unit `count` units after the one starting at `start` (count may be < 0). */
function shiftUnit(start: string, unit: Unit, count: number): string {
  if (unit === 'day') return addDays(start, count);
  if (unit === 'week') return addDays(start, 7 * count);
  const { year, month } = parseDate(start);
  const months = unit === 'month' ? count : unit === 'quarter' ? 3 * count : 12 * count;
  const index = year * 12 + (month - 1) + months;
  return formatDate({ year: Math.floor(index / 12), month: (index % 12) + 1, day: 1 });
}

/**
 * The dates a period covers, from and to inclusive:
 *
 * - `relative`: `span` whole units starting `offset` units before the current one. With `toDate`,
 *   a span that reaches the current unit ends today ("this month" so far, "last 3 months"
 *   including this month so far).
 * - `last_n_days`: the last `n` days, today included.
 * - `range`: as given; an open range ends today.
 */
export function resolvePeriod(period: Period, ctx: PeriodContext): DateRange {
  if (period.type === 'last_n_days') {
    return { from: addDays(ctx.today, -(period.n - 1)), to: ctx.today };
  }
  if (period.type === 'range') return { from: period.from, to: period.to ?? ctx.today };

  const span = period.span ?? 1;
  const current = unitStart(ctx.today, period.unit, ctx.weekStart);
  const from = shiftUnit(current, period.unit, period.offset);
  const end = addDays(shiftUnit(current, period.unit, period.offset + span), -1);
  const reachesToday = period.offset + span - 1 >= 0;
  return { from, to: period.toDate === true && reachesToday && end > ctx.today ? ctx.today : end };
}

/** True when the period is the current unit "to date", as plan 5's compare rule means it. */
export function isToDate(period: Period): boolean {
  return (
    period.type === 'relative' &&
    period.toDate === true &&
    period.offset + (period.span ?? 1) - 1 === 0
  );
}

/**
 * Compare alignment (plan 5, 7.4): when the main period is "to date", the comparison period is
 * clipped to the same number of elapsed days, so "this month vs last month" on the 14th compares
 * the 1st–14th of each. Otherwise both resolve as they are. `clipped` tells the interface to show
 * both ranges.
 */
export function alignComparison(
  main: Period,
  comparison: Period,
  ctx: PeriodContext,
): { main: DateRange; comparison: DateRange; clipped: boolean } {
  const mainRange = resolvePeriod(main, ctx);
  const comparisonRange = resolvePeriod(comparison, ctx);
  if (!isToDate(main)) return { main: mainRange, comparison: comparisonRange, clipped: false };
  const elapsed = daysBetween(mainRange.from, mainRange.to);
  const clippedTo = addDays(comparisonRange.from, elapsed);
  if (clippedTo >= comparisonRange.to) {
    return { main: mainRange, comparison: comparisonRange, clipped: false };
  }
  return {
    main: mainRange,
    comparison: { from: comparisonRange.from, to: clippedTo },
    clipped: true,
  };
}

/**
 * "In August" and "since August" (plan 5) as range periods over the most recent August that has
 * started: this year's once 1 August has come, otherwise last year's. "In" runs to the month's
 * end, or to today while it is still the current month (the range is then left open); "since"
 * runs to today.
 */
export function monthPeriod(
  month: number,
  ctx: Pick<PeriodContext, 'today'>,
  mode: 'in' | 'since',
): Period {
  if (!Number.isInteger(month) || month < 1 || month > 12) {
    throw new Error(`Not a month: ${String(month)}`);
  }
  const today = parseDate(ctx.today);
  const year = month <= today.month ? today.year : today.year - 1;
  const from = formatDate({ year, month, day: 1 });
  const isCurrent = year === today.year && month === today.month;
  if (mode === 'since' || isCurrent) return { type: 'range', from };
  return { type: 'range', from, to: formatDate({ year, month, day: daysInMonth(year, month) }) };
}
