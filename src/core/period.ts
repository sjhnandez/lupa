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

/** The rolling window of days with data (plan 6.6). */
export const WINDOW_DAYS = 548;

/** The days with data when the dataset's date is `today`: yesterday, back 547 days. */
export function dataWindow(today: string): DateRange {
  const to = addDays(today, -1);
  return { from: addDays(to, -(WINDOW_DAYS - 1)), to };
}

type Unit = 'day' | 'week' | 'month' | 'quarter' | 'year';

/** The first day of the unit that contains `date`. */
export function unitStart(date: string, unit: Unit, weekStart: 'sun' | 'mon'): string {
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
  return monthStart(year, month, months);
}

/** The last day of the unit that starts on `start`. */
export function unitEnd(start: string, unit: Unit): string {
  return addDays(shiftUnit(start, unit, 1), -1);
}

/** The 1st of the month `months` after (year, month). */
function monthStart(year: number, month: number, months: number): string {
  const index = year * 12 + (month - 1) + months;
  return formatDate({ year: Math.floor(index / 12), month: (index % 12) + 1, day: 1 });
}

/**
 * The first day of every unit that overlaps the range, in order. The first one can start before
 * the range does (a range that begins mid-week).
 */
export function bucketStarts(
  range: DateRange,
  unit: 'day' | 'week' | 'month',
  weekStart: 'sun' | 'mon',
): string[] {
  const starts: string[] = [];
  for (
    let start = unitStart(range.from, unit, weekStart);
    start <= range.to;
    start = shiftUnit(start, unit, 1)
  ) {
    starts.push(start);
  }
  return starts;
}

/**
 * The dates a period covers, from and to inclusive:
 *
 * - `relative`: `span` whole units starting `offset` units before the current one. With `toDate`,
 *   a span that reaches the current unit ends today ("this month" so far, "last 3 months"
 *   including this month so far). A span may not run past the current unit (validateSpec
 *   rejects it as `period_span`); this throws if one does.
 * - `last_n_days`: the last `n` days, today included.
 * - `range`: as given; an open range ends today, or on its first day if that is later.
 */
export function resolvePeriod(period: Period, ctx: PeriodContext): DateRange {
  if (period.type === 'last_n_days') {
    return { from: addDays(ctx.today, -(period.n - 1)), to: ctx.today };
  }
  if (period.type === 'range') {
    const to = period.to ?? (period.from > ctx.today ? period.from : ctx.today);
    return { from: period.from, to };
  }

  const span = period.span ?? 1;
  const lastUnit = period.offset + span - 1;
  if (lastUnit > 0) throw new Error('A relative period may not run past the current unit.');
  const current = unitStart(ctx.today, period.unit, ctx.weekStart);
  const from = shiftUnit(current, period.unit, period.offset);
  const end = addDays(shiftUnit(current, period.unit, period.offset + span), -1);
  // The current unit has today in it, so it never ends before.
  const clip = period.toDate === true && lastUnit === 0;
  return { from, to: clip ? ctx.today : end };
}

/**
 * Two periods compared, aligned on the days that have data (plan 5, 7.4). Data runs through
 * yesterday, so a period that contains today is still in progress:
 *
 * - it is cut back to yesterday (or to nothing, on its first day);
 * - the other period, if longer, is shortened to the same stretch: the same months and day of the
 *   month when both start on a 1st (so leap years don't shift it), the same number of days
 *   otherwise;
 * - `inProgress` tells the interface to show both ranges.
 *
 * Either period may be the one in progress ("last month vs this month" aligns too). A null range
 * has no days yet. When both are in progress, both are cut back to yesterday and neither is
 * shortened.
 */
export type Alignment = {
  main: DateRange | null;
  comparison: DateRange | null;
  inProgress: boolean;
  /** Which period was shortened to match the other's elapsed days. */
  shortened: 'main' | 'comparison' | null;
};

const contains = (range: DateRange, day: string) => range.from <= day && day <= range.to;

/** A range that contains today, cut back to yesterday, which has data. */
function throughYesterday({ from }: DateRange, today: string): DateRange | null {
  const to = addDays(today, -1);
  return to < from ? null : { from, to };
}

/** The day in a period starting at `otherStart` at the position `day` has from `start`. */
function samePosition(start: string, day: string, otherStart: string): string {
  if (start.endsWith('-01') && otherStart.endsWith('-01')) {
    const s = parseDate(start);
    const d = parseDate(day);
    const o = parseDate(otherStart);
    const month = parseDate(
      monthStart(o.year, o.month, (d.year - s.year) * 12 + d.month - s.month),
    );
    return formatDate({ ...month, day: Math.min(d.day, daysInMonth(month.year, month.month)) });
  }
  return addDays(otherStart, daysBetween(start, day));
}

export function alignComparison(main: Period, comparison: Period, ctx: PeriodContext): Alignment {
  const a = resolvePeriod(main, ctx);
  const b = resolvePeriod(comparison, ctx);
  const aLive = contains(a, ctx.today);
  const bLive = contains(b, ctx.today);
  if (!aLive && !bLive) return { main: a, comparison: b, inProgress: false, shortened: null };
  if (aLive && bLive) {
    return {
      main: throughYesterday(a, ctx.today),
      comparison: throughYesterday(b, ctx.today),
      inProgress: true,
      shortened: null,
    };
  }
  const live = aLive ? a : b;
  const done = aLive ? b : a;
  const liveData = throughYesterday(live, ctx.today);
  let doneData: DateRange | null = done;
  if (liveData === null) doneData = null;
  else {
    const end = samePosition(live.from, liveData.to, done.from);
    if (end < done.to) doneData = { from: done.from, to: end };
  }
  const shortened = doneData !== done;
  return aLive
    ? {
        main: liveData,
        comparison: doneData,
        inProgress: true,
        shortened: shortened ? 'comparison' : null,
      }
    : {
        main: doneData,
        comparison: liveData,
        inProgress: true,
        shortened: shortened ? 'main' : null,
      };
}

/**
 * The period just before this one, as long as it (plan 7.6): last month for this month, the 30 days
 * before for the past 30 days. Ranges and an absent period have no natural one.
 */
export function previousPeriod(period: Period | undefined, ctx: PeriodContext): Period | null {
  if (period?.type === 'relative') {
    const span = period.span ?? 1;
    return { type: 'relative', unit: period.unit, offset: period.offset - span, span };
  }
  if (period?.type === 'last_n_days') {
    const { from } = resolvePeriod(period, ctx);
    return { type: 'range', from: addDays(from, -period.n), to: addDays(from, -1) };
  }
  return null;
}

/**
 * "In August" and "since August" (plan 5) as range periods over the most recent August that has
 * started: this year's once 1 August has come, otherwise last year's. "In" always runs to the
 * month's end, so a saved or shared spec keeps meaning that month; while it is the current month,
 * the days after today simply have no data yet. "Since" is open, ending today.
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
  if (mode === 'since') return { type: 'range', from };
  return { type: 'range', from, to: formatDate({ year, month, day: daysInMonth(year, month) }) };
}
