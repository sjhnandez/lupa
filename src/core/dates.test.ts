import { describe, expect, it } from 'vitest';

import {
  addDays,
  datesBetween,
  daysBetween,
  daysInMonth,
  parseDate,
  previousMonth,
  weekday,
} from './dates';

describe('local dates', () => {
  it('adds days across months, years and leap days', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2027-03-01', -1)).toBe('2027-02-28');
    expect(addDays('2026-12-13', -547)).toBe('2025-06-14');
  });

  it('counts days between dates, in either order', () => {
    expect(daysBetween('2026-12-01', '2026-12-13')).toBe(12);
    expect(daysBetween('2026-12-13', '2026-12-01')).toBe(-12);
    expect(daysBetween('2025-01-01', '2026-01-01')).toBe(365);
  });

  it('gives weekdays from Sunday (0)', () => {
    expect(weekday('2026-12-13')).toBe(0);
    expect(weekday('2025-01-03')).toBe(5);
  });

  it('knows month lengths', () => {
    expect(daysInMonth(2028, 2)).toBe(29);
    expect(daysInMonth(2027, 2)).toBe(28);
    expect(daysInMonth(2026, 12)).toBe(31);
  });

  it('lists the dates of a range, inclusive', () => {
    expect(datesBetween('2026-12-30', '2027-01-02')).toEqual([
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
    ]);
    expect(datesBetween('2026-12-02', '2026-12-01')).toEqual([]);
  });

  it('finds the previous calendar month, across a year', () => {
    expect(previousMonth('2027-01-20')).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(previousMonth('2028-03-20')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
  });

  it('rejects text that is not a calendar date', () => {
    expect(() => parseDate('2026-02-30')).toThrow(/calendar/);
    expect(() => parseDate('2026-2-3')).toThrow(/YYYY-MM-DD/);
  });
});
