import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { periodContext } from '@/data/catalog';

import { addDays, daysBetween, weekday } from './dates';
import {
  alignComparison,
  isToDate,
  monthPeriod,
  resolvePeriod,
  type PeriodContext,
} from './period';
import type { Period } from './spec';

const us = (today: string) => periodContext('us', today);
const co = (today: string) => periodContext('co', today);
const both = (today: string) => [us(today), co(today)];

// The plan's period table (section 5) as specs.
const thisMonth: Period = { type: 'relative', unit: 'month', offset: 0, toDate: true };
const lastMonth: Period = { type: 'relative', unit: 'month', offset: -1 };
const last3Months: Period = { type: 'relative', unit: 'month', offset: -2, span: 3, toDate: true };
const past7Days: Period = { type: 'last_n_days', n: 7 };
const thisWeek: Period = { type: 'relative', unit: 'week', offset: 0, toDate: true };
const thisYear: Period = { type: 'relative', unit: 'year', offset: 0, toDate: true };
const lastYear: Period = { type: 'relative', unit: 'year', offset: -1 };
const recently: Period = { type: 'last_n_days', n: 30 };

/** Boundary days: mid-month, the 1st, the last day, New Year's Day, New Year's Eve, a leap day. */
const MID = '2026-12-14';
const FIRST = '2026-12-01';
const LAST = '2026-11-30';
const NEW_YEAR = '2027-01-01';
const NEW_YEARS_EVE = '2026-12-31';
const LEAP = '2028-02-29';

describe('resolvePeriod: the plan 5 table, at month and year boundaries, in both datasets', () => {
  it.each<[string, Period, string, string, string]>([
    ['this month', thisMonth, MID, '2026-12-01', '2026-12-14'],
    ['this month', thisMonth, FIRST, '2026-12-01', '2026-12-01'],
    ['this month', thisMonth, LAST, '2026-11-01', '2026-11-30'],
    ['this month', thisMonth, NEW_YEAR, '2027-01-01', '2027-01-01'],
    ['this month', thisMonth, NEW_YEARS_EVE, '2026-12-01', '2026-12-31'],
    ['this month', thisMonth, LEAP, '2028-02-01', '2028-02-29'],
    ['last month', lastMonth, MID, '2026-11-01', '2026-11-30'],
    ['last month', lastMonth, FIRST, '2026-11-01', '2026-11-30'],
    ['last month', lastMonth, LAST, '2026-10-01', '2026-10-31'],
    ['last month', lastMonth, NEW_YEAR, '2026-12-01', '2026-12-31'],
    ['last month', lastMonth, LEAP, '2028-01-01', '2028-01-31'],
    ['last month', lastMonth, '2028-03-15', '2028-02-01', '2028-02-29'],
    ['last 3 months', last3Months, MID, '2026-10-01', '2026-12-14'],
    ['last 3 months', last3Months, FIRST, '2026-10-01', '2026-12-01'],
    ['last 3 months', last3Months, LAST, '2026-09-01', '2026-11-30'],
    ['last 3 months', last3Months, NEW_YEAR, '2026-11-01', '2027-01-01'],
    ['last 3 months', last3Months, LEAP, '2027-12-01', '2028-02-29'],
    ['past 7 days', past7Days, MID, '2026-12-08', '2026-12-14'],
    ['past 7 days', past7Days, FIRST, '2026-11-25', '2026-12-01'],
    ['past 7 days', past7Days, NEW_YEAR, '2026-12-26', '2027-01-01'],
    ['past 7 days', past7Days, LEAP, '2028-02-23', '2028-02-29'],
    ['this year', thisYear, MID, '2026-01-01', '2026-12-14'],
    ['this year', thisYear, NEW_YEAR, '2027-01-01', '2027-01-01'],
    ['this year', thisYear, NEW_YEARS_EVE, '2026-01-01', '2026-12-31'],
    ['this year', thisYear, LEAP, '2028-01-01', '2028-02-29'],
    ['last year', lastYear, MID, '2025-01-01', '2025-12-31'],
    ['last year', lastYear, NEW_YEAR, '2026-01-01', '2026-12-31'],
    ['last year', lastYear, NEW_YEARS_EVE, '2025-01-01', '2025-12-31'],
    ['recently', recently, MID, '2026-11-15', '2026-12-14'],
    ['recently', recently, NEW_YEAR, '2026-12-03', '2027-01-01'],
    ['recently', recently, LEAP, '2028-01-31', '2028-02-29'],
  ])('%s on %s gives %s to %s', (_, period, today, from, to) => {
    for (const ctx of both(today)) expect(resolvePeriod(period, ctx)).toEqual({ from, to });
  });

  it.each<[string, string, string, string]>([
    // today (weekday), us from (Sunday weeks), co from (Monday weeks)
    ['2026-12-14 (Monday)', MID, '2026-12-13', '2026-12-14'],
    ['2026-12-13 (Sunday)', '2026-12-13', '2026-12-13', '2026-12-07'],
    ['2026-12-19 (Saturday)', '2026-12-19', '2026-12-13', '2026-12-14'],
    ['2026-12-01 (Tuesday)', FIRST, '2026-11-29', '2026-11-30'],
    ['2027-01-01 (Friday)', NEW_YEAR, '2026-12-27', '2026-12-28'],
    ['2028-02-29 (Tuesday)', LEAP, '2028-02-27', '2028-02-28'],
  ])('this week on %s starts on Sunday in us and Monday in co', (_, today, usFrom, coFrom) => {
    expect(resolvePeriod(thisWeek, us(today))).toEqual({ from: usFrom, to: today });
    expect(resolvePeriod(thisWeek, co(today))).toEqual({ from: coFrom, to: today });
    expect(weekday(usFrom)).toBe(0);
    expect(weekday(coFrom)).toBe(1);
  });

  it('last week runs Sunday to Saturday in us and Monday to Sunday in co', () => {
    const lastWeek: Period = { type: 'relative', unit: 'week', offset: -1 };
    expect(resolvePeriod(lastWeek, us(MID))).toEqual({ from: '2026-12-06', to: '2026-12-12' });
    expect(resolvePeriod(lastWeek, co(MID))).toEqual({ from: '2026-12-07', to: '2026-12-13' });
  });

  it.each<[string, number, string, string, string]>([
    ['in August, in December', 12, MID, '2026-08-01', '2026-08-31'],
    ['in August, in February', 2, LEAP, '2027-08-01', '2027-08-31'],
    ['in August, on 31 July', 7, '2026-07-31', '2025-08-01', '2025-08-31'],
    ['in August, on 1 August', 8, '2026-08-01', '2026-08-01', '2026-08-01'],
    ['in August, on 15 August', 8, '2026-08-15', '2026-08-01', '2026-08-15'],
    ['in August, on New Year’s Day', 1, NEW_YEAR, '2026-08-01', '2026-08-31'],
  ])('%s picks the most recent August that has started', (_, _month, today, from, to) => {
    const period = monthPeriod(8, { today }, 'in');
    for (const ctx of both(today)) expect(resolvePeriod(period, ctx)).toEqual({ from, to });
  });

  it.each<[string, string, string]>([
    [MID, '2026-08-01', MID],
    [LEAP, '2027-08-01', LEAP],
    ['2026-07-31', '2025-08-01', '2026-07-31'],
    ['2026-08-01', '2026-08-01', '2026-08-01'],
  ])('since August on %s runs from %s to today', (today, from, to) => {
    const period = monthPeriod(8, { today }, 'since');
    expect(period).toEqual({ type: 'range', from });
    for (const ctx of both(today)) expect(resolvePeriod(period, ctx)).toEqual({ from, to });
  });

  it('leaves "in August" open while it is still August, closed afterwards', () => {
    expect(monthPeriod(8, { today: '2026-08-20' }, 'in')).toEqual({
      type: 'range',
      from: '2026-08-01',
    });
    expect(monthPeriod(8, { today: '2026-09-01' }, 'in')).toEqual({
      type: 'range',
      from: '2026-08-01',
      to: '2026-08-31',
    });
    expect(monthPeriod(2, { today: '2029-03-01' }, 'in')).toEqual({
      type: 'range',
      from: '2029-02-01',
      to: '2029-02-28',
    });
    expect(monthPeriod(12, { today: '2026-12-31' }, 'in')).toEqual({
      type: 'range',
      from: '2026-12-01',
    });
    expect(monthPeriod(1, { today: '2026-12-31' }, 'in')).toMatchObject({
      from: '2026-01-01',
      to: '2026-01-31',
    });
  });

  it('refuses a month that does not exist', () => {
    for (const month of [0, 13, 1.5]) {
      expect(() => monthPeriod(month, { today: MID }, 'in')).toThrow(/Not a month/);
    }
  });
});

describe('resolvePeriod: every form', () => {
  const ctx = us(MID);

  it.each<[string, Period, string, string]>([
    ['today', { type: 'relative', unit: 'day', offset: 0 }, MID, MID],
    ['yesterday', { type: 'relative', unit: 'day', offset: -1 }, '2026-12-13', '2026-12-13'],
    ['3 days ago', { type: 'relative', unit: 'day', offset: -3 }, '2026-12-11', '2026-12-11'],
    ['the past day', { type: 'last_n_days', n: 1 }, MID, MID],
    [
      'this quarter',
      { type: 'relative', unit: 'quarter', offset: 0, toDate: true },
      '2026-10-01',
      MID,
    ],
    ['last quarter', { type: 'relative', unit: 'quarter', offset: -1 }, '2026-07-01', '2026-09-30'],
    [
      '4 quarters ago',
      { type: 'relative', unit: 'quarter', offset: -4 },
      '2025-10-01',
      '2025-12-31',
    ],
    [
      'this month without toDate',
      { type: 'relative', unit: 'month', offset: 0 },
      '2026-12-01',
      '2026-12-31',
    ],
    ['last month with toDate', { ...lastMonth, toDate: true }, '2026-11-01', '2026-11-30'],
    [
      'a span that ends before now',
      { type: 'relative', unit: 'month', offset: -5, span: 3 },
      '2026-07-01',
      '2026-09-30',
    ],
    [
      'a span that ends before now, with toDate',
      { type: 'relative', unit: 'month', offset: -5, span: 3, toDate: true },
      '2026-07-01',
      '2026-09-30',
    ],
    [
      '24 months back',
      { type: 'relative', unit: 'month', offset: -24 },
      '2024-12-01',
      '2024-12-31',
    ],
    [
      'the last 24 months',
      { type: 'relative', unit: 'month', offset: -23, span: 24, toDate: true },
      '2025-01-01',
      MID,
    ],
    [
      'the last 2 years',
      { type: 'relative', unit: 'year', offset: -1, span: 2 },
      '2025-01-01',
      '2026-12-31',
    ],
    ['the past 548 days', { type: 'last_n_days', n: 548 }, '2025-06-15', MID],
    [
      'a closed range',
      { type: 'range', from: '2026-03-02', to: '2026-04-09' },
      '2026-03-02',
      '2026-04-09',
    ],
    ['an open range', { type: 'range', from: '2026-03-02' }, '2026-03-02', MID],
  ])('%s', (_, period, from, to) => {
    expect(resolvePeriod(period, ctx)).toEqual({ from, to });
  });

  it('starts the quarter in January, April, July and October', () => {
    const quarter: Period = { type: 'relative', unit: 'quarter', offset: 0 };
    expect(resolvePeriod(quarter, us('2026-03-31'))).toEqual({
      from: '2026-01-01',
      to: '2026-03-31',
    });
    expect(resolvePeriod(quarter, us('2026-04-01'))).toEqual({
      from: '2026-04-01',
      to: '2026-06-30',
    });
    expect(resolvePeriod(quarter, us('2026-08-15'))).toEqual({
      from: '2026-07-01',
      to: '2026-09-30',
    });
    expect(resolvePeriod(quarter, us(NEW_YEARS_EVE))).toEqual({
      from: '2026-10-01',
      to: '2026-12-31',
    });
  });
});

describe('alignComparison (plan 5, 7.4)', () => {
  it('clips the comparison to the days elapsed in a "to date" period', () => {
    expect(alignComparison(thisMonth, lastMonth, us(MID))).toEqual({
      main: { from: '2026-12-01', to: '2026-12-14' },
      comparison: { from: '2026-11-01', to: '2026-11-14' },
      clipped: true,
    });
    expect(alignComparison(thisYear, lastYear, co(MID))).toEqual({
      main: { from: '2026-01-01', to: '2026-12-14' },
      comparison: { from: '2025-01-01', to: '2025-12-14' },
      clipped: true,
    });
    expect(
      alignComparison(thisWeek, { type: 'relative', unit: 'week', offset: -1 }, co(MID)),
    ).toEqual({
      main: { from: '2026-12-14', to: '2026-12-14' },
      comparison: { from: '2026-12-07', to: '2026-12-07' },
      clipped: true,
    });
  });

  it('clips by elapsed days, not calendar days, across months of different lengths', () => {
    expect(alignComparison(thisMonth, lastMonth, us(LAST))).toEqual({
      main: { from: '2026-11-01', to: '2026-11-30' },
      comparison: { from: '2026-10-01', to: '2026-10-30' },
      clipped: true,
    });
  });

  it('leaves a comparison that is already shorter alone', () => {
    expect(alignComparison(thisMonth, lastMonth, us('2027-03-31'))).toEqual({
      main: { from: '2027-03-01', to: '2027-03-31' },
      comparison: { from: '2027-02-01', to: '2027-02-28' },
      clipped: false,
    });
  });

  it('does not clip when the main period is not "to date"', () => {
    const twoMonthsAgo: Period = { type: 'relative', unit: 'month', offset: -2 };
    expect(alignComparison(lastMonth, twoMonthsAgo, us(MID))).toEqual({
      main: { from: '2026-11-01', to: '2026-11-30' },
      comparison: { from: '2026-10-01', to: '2026-10-31' },
      clipped: false,
    });
    expect(alignComparison(past7Days, { type: 'last_n_days', n: 3 }, us(MID)).clipped).toBe(false);
    expect(
      alignComparison({ type: 'relative', unit: 'month', offset: 0 }, lastMonth, us(MID)).clipped,
    ).toBe(false);
  });

  it('knows which periods are "to date"', () => {
    expect(isToDate(thisMonth)).toBe(true);
    expect(isToDate(last3Months)).toBe(true);
    expect(isToDate({ ...thisMonth, toDate: false })).toBe(false);
    expect(isToDate({ type: 'relative', unit: 'month', offset: -1, toDate: true })).toBe(false);
    expect(isToDate(past7Days)).toBe(false);
    expect(isToDate({ type: 'range', from: '2026-08-01' })).toBe(false);
  });
});

describe('resolvePeriod: properties', () => {
  const today = fc.integer({ min: 0, max: 7 * 365 }).map((n) => addDays('2024-01-01', n));
  const unit = fc.constantFrom(
    'day' as const,
    'week' as const,
    'month' as const,
    'quarter' as const,
    'year' as const,
  );
  const relative = fc.integer({ min: -24, max: 0 }).chain((offset) =>
    fc.record({
      type: fc.constant('relative' as const),
      unit,
      offset: fc.constant(offset),
      span: fc.integer({ min: 1, max: Math.min(24, 1 - offset) }),
      toDate: fc.boolean(),
    }),
  );
  const ctxArb = fc
    .tuple(today, fc.constantFrom<'sun' | 'mon'>('sun', 'mon'))
    .map(([t, weekStart]): PeriodContext => ({ today: t, weekStart }));

  it('gives whole units, from ≤ to, ending today when clipped to date', () => {
    fc.assert(
      fc.property(relative, ctxArb, (period, ctx) => {
        const { from, to } = resolvePeriod(period, ctx);
        expect(from <= to).toBe(true);
        const unclipped = resolvePeriod({ ...period, toDate: false }, ctx);
        expect(unclipped.from).toBe(from);
        if (isToDate(period)) expect(to).toBe(ctx.today < unclipped.to ? ctx.today : unclipped.to);
        else expect(to).toBe(unclipped.to);
        if (period.unit === 'day')
          expect(daysBetween(unclipped.from, unclipped.to) + 1).toBe(period.span);
        if (period.unit === 'week')
          expect(daysBetween(unclipped.from, unclipped.to) + 1).toBe(7 * period.span);
        if (period.unit === 'week') expect(weekday(from)).toBe(ctx.weekStart === 'sun' ? 0 : 1);
        if (period.unit !== 'day' && period.unit !== 'week')
          expect(from.endsWith('-01')).toBe(true);
      }),
      { numRuns: 500 },
    );
  });

  it('ends the past n days today and spans n days', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 548 }), ctxArb, (n, ctx) => {
        const { from, to } = resolvePeriod({ type: 'last_n_days', n }, ctx);
        expect(to).toBe(ctx.today);
        expect(daysBetween(from, to) + 1).toBe(n);
      }),
    );
  });
});
