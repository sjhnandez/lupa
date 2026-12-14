/**
 * Calendar arithmetic on local dates written `YYYY-MM-DD`. A date here is a day in the dataset's
 * own calendar, so the arithmetic runs in UTC and no time zone is involved.
 */

const DAY_MS = 86_400_000;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export type DateParts = { year: number; month: number; day: number };

export function parseDate(date: string): DateParts {
  const match = ISO_DATE.exec(date);
  if (!match) throw new Error(`Not a YYYY-MM-DD date: ${date}`);
  const parts = { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
  if (formatDate(parts) !== date) throw new Error(`Not a calendar date: ${date}`);
  return parts;
}

export function formatDate({ year, month, day }: DateParts): string {
  const at = new Date(Date.UTC(year, month - 1, day));
  return at.toISOString().slice(0, 10);
}

export function addDays(date: string, days: number): string {
  const { year, month, day } = parseDate(date);
  return new Date(Date.UTC(year, month - 1, day) + days * DAY_MS).toISOString().slice(0, 10);
}

/** Whole days from `from` to `to` (negative when `to` is earlier). */
export function daysBetween(from: string, to: string): number {
  const a = parseDate(from);
  const b = parseDate(to);
  return Math.round(
    (Date.UTC(b.year, b.month - 1, b.day) - Date.UTC(a.year, a.month - 1, a.day)) / DAY_MS,
  );
}

/** 0 for Sunday through 6 for Saturday. */
export function weekday(date: string): number {
  const { year, month, day } = parseDate(date);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** The dates from `from` to `to`, inclusive. */
export function datesBetween(from: string, to: string): string[] {
  const count = daysBetween(from, to);
  return Array.from({ length: Math.max(0, count + 1) }, (_, i) => addDays(from, i));
}

/** The first and last date of the calendar month before the one `date` is in. */
export function previousMonth(date: string): { from: string; to: string } {
  const { year, month } = parseDate(date);
  const prevYear = month === 1 ? year - 1 : year;
  const prevMonth = month === 1 ? 12 : month - 1;
  return {
    from: formatDate({ year: prevYear, month: prevMonth, day: 1 }),
    to: formatDate({ year: prevYear, month: prevMonth, day: daysInMonth(prevYear, prevMonth) }),
  };
}
