import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { periodContext } from '@/data/catalog';

import { addDays, daysBetween, weekday } from './dates';
import {
  alignComparison,
  bucketStarts,
  dataWindow,
  monthPeriod,
  previousPeriod,
  resolvePeriod,
  unitEnd,
  WINDOW_DAYS,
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

  it.each<[string, string, string, string]>([
    ['in December', MID, '2026-08-01', '2026-08-31'],
    ['in February', LEAP, '2027-08-01', '2027-08-31'],
    ['on 31 July', '2026-07-31', '2025-08-01', '2025-08-31'],
    ['on 1 August', '2026-08-01', '2026-08-01', '2026-08-31'],
    ['on 15 August', '2026-08-15', '2026-08-01', '2026-08-31'],
    ['on New Year’s Day', NEW_YEAR, '2026-08-01', '2026-08-31'],
  ])(
    'in August, %s, means the most recent August that has started, whole',
    (_, today, from, to) => {
      const period = monthPeriod(8, { today }, 'in');
      expect(period).toEqual({ type: 'range', from, to });
      for (const ctx of both(today)) expect(resolvePeriod(period, ctx)).toEqual({ from, to });
    },
  );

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

  it('closes "in" at the month end, February and the current month included', () => {
    expect(monthPeriod(2, { today: '2029-03-01' }, 'in')).toEqual({
      type: 'range',
      from: '2029-02-01',
      to: '2029-02-28',
    });
    expect(monthPeriod(2, { today: LEAP }, 'in')).toEqual({
      type: 'range',
      from: '2028-02-01',
      to: '2028-02-29',
    });
    expect(monthPeriod(12, { today: NEW_YEARS_EVE }, 'in')).toMatchObject({
      from: '2026-12-01',
      to: '2026-12-31',
    });
    expect(monthPeriod(1, { today: NEW_YEARS_EVE }, 'in')).toMatchObject({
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
    ['an open range starting today', { type: 'range', from: MID }, MID, MID],
    [
      'an open range starting in the future',
      { type: 'range', from: '2027-02-01' },
      '2027-02-01',
      '2027-02-01',
    ],
  ])('%s', (_, period, from, to) => {
    expect(resolvePeriod(period, ctx)).toEqual({ from, to });
  });

  it('refuses a relative period that runs past the current unit', () => {
    expect(() =>
      resolvePeriod({ type: 'relative', unit: 'month', offset: 0, span: 2 }, ctx),
    ).toThrow(/past the current unit/);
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

describe('dataWindow', () => {
  it('is the 548 days that end yesterday', () => {
    expect(dataWindow('2026-12-16')).toEqual({ from: '2025-06-16', to: '2026-12-15' });
    const { from, to } = dataWindow(LEAP);
    expect(daysBetween(from, to) + 1).toBe(WINDOW_DAYS);
  });
});

describe('unitEnd', () => {
  it.each([
    ['2026-12-07', 'week', '2026-12-13'],
    ['2028-02-01', 'month', '2028-02-29'],
    ['2026-01-01', 'year', '2026-12-31'],
    ['2026-12-05', 'day', '2026-12-05'],
  ] as const)('of %s, a %s, is %s', (start, unit, end) => {
    expect(unitEnd(start, unit)).toBe(end);
  });
});

describe('previousPeriod', () => {
  it.each<[string, Period, object]>([
    ['this month', thisMonth, { type: 'relative', unit: 'month', offset: -1, span: 1 }],
    ['last year', lastYear, { type: 'relative', unit: 'year', offset: -2, span: 1 }],
    ['last 3 months', last3Months, { type: 'relative', unit: 'month', offset: -5, span: 3 }],
    ['past 7 days', past7Days, { type: 'range', from: '2026-12-01', to: '2026-12-07' }],
  ])('of %s is as long, and ends where it starts', (_, period, previous) => {
    const before = previousPeriod(period, us(MID));
    expect(before).toEqual(previous);
    if (before) {
      expect(addDays(resolvePeriod(before, us(MID)).to, 1)).toBe(
        resolvePeriod(period, us(MID)).from,
      );
    }
  });

  it('is null for a range or no period', () => {
    expect(previousPeriod({ type: 'range', from: '2026-08-01' }, us(MID))).toBeNull();
    expect(previousPeriod(undefined, us(MID))).toBeNull();
  });
});

describe('bucketStarts', () => {
  const range = { from: '2026-11-25', to: '2026-12-08' }; // a Wednesday to a Tuesday

  it('lists every unit that overlaps the range, from the start of the first', () => {
    expect(bucketStarts(range, 'month', 'sun')).toEqual(['2026-11-01', '2026-12-01']);
    expect(bucketStarts(range, 'week', 'sun')).toEqual(['2026-11-22', '2026-11-29', '2026-12-06']);
    expect(bucketStarts(range, 'week', 'mon')).toEqual(['2026-11-23', '2026-11-30', '2026-12-07']);
    expect(bucketStarts(range, 'day', 'mon')).toHaveLength(14);
  });

  it('gives one bucket for one day, even the last day of a unit', () => {
    const day = { from: LAST, to: LAST };
    expect(bucketStarts(day, 'month', 'mon')).toEqual(['2026-11-01']);
    expect(bucketStarts(day, 'day', 'mon')).toEqual([LAST]);
  });
});

describe('alignComparison (plan 5, 7.4)', () => {
  const twoMonthsAgo: Period = { type: 'relative', unit: 'month', offset: -2 };
  const lastWeek: Period = { type: 'relative', unit: 'week', offset: -1 };

  it('cuts the period in progress back to yesterday and the other to the same stretch', () => {
    expect(alignComparison(thisMonth, lastMonth, us(MID))).toEqual({
      main: { from: '2026-12-01', to: '2026-12-13' },
      comparison: { from: '2026-11-01', to: '2026-11-13' },
      inProgress: true,
      shortened: 'comparison',
    });
    expect(alignComparison(thisYear, lastYear, co(MID))).toEqual({
      main: { from: '2026-01-01', to: '2026-12-13' },
      comparison: { from: '2025-01-01', to: '2025-12-13' },
      inProgress: true,
      shortened: 'comparison',
    });
  });

  it('aligns on the calendar when both start on a 1st, so months and leap years line up', () => {
    expect(alignComparison(thisMonth, lastMonth, us(LAST))).toMatchObject({
      main: { from: '2026-11-01', to: '2026-11-29' },
      comparison: { from: '2026-10-01', to: '2026-10-29' },
    });
    expect(alignComparison(thisYear, lastYear, us('2028-12-14'))).toMatchObject({
      main: { from: '2028-01-01', to: '2028-12-13' },
      comparison: { from: '2027-01-01', to: '2027-12-13' },
    });
    expect(alignComparison(thisYear, lastYear, us('2029-03-01'))).toMatchObject({
      main: { from: '2029-01-01', to: '2029-02-28' },
      comparison: { from: '2028-01-01', to: '2028-02-28' },
    });
  });

  it('counts days when a period does not start on a 1st', () => {
    const november: Period = { type: 'range', from: '2026-11-01', to: '2026-11-30' };
    expect(alignComparison(past7Days, november, us(MID))).toEqual({
      main: { from: '2026-12-08', to: '2026-12-13' },
      comparison: { from: '2026-11-01', to: '2026-11-06' },
      inProgress: true,
      shortened: 'comparison',
    });
  });

  it('leaves a comparison that is already shorter whole, but still in progress', () => {
    expect(alignComparison(thisMonth, lastMonth, us('2027-03-31'))).toEqual({
      main: { from: '2027-03-01', to: '2027-03-30' },
      comparison: { from: '2027-02-01', to: '2027-02-28' },
      inProgress: true,
      shortened: null,
    });
  });

  it('has nothing to compare on the first day of the period in progress', () => {
    expect(alignComparison(thisWeek, lastWeek, co(MID))).toEqual({
      main: null,
      comparison: null,
      inProgress: true,
      shortened: 'comparison',
    });
    expect(alignComparison(thisMonth, lastMonth, us(FIRST))).toMatchObject({
      main: null,
      comparison: null,
    });
  });

  it('aligns when the comparison is the period in progress', () => {
    expect(alignComparison(lastMonth, thisMonth, us(MID))).toEqual({
      main: { from: '2026-11-01', to: '2026-11-13' },
      comparison: { from: '2026-12-01', to: '2026-12-13' },
      inProgress: true,
      shortened: 'main',
    });
  });

  it('treats the current month as a range the same way ("December vs November")', () => {
    const december = monthPeriod(12, { today: MID }, 'in');
    const november = monthPeriod(11, { today: MID }, 'in');
    expect(alignComparison(december, november, us(MID))).toEqual({
      main: { from: '2026-12-01', to: '2026-12-13' },
      comparison: { from: '2026-11-01', to: '2026-11-13' },
      inProgress: true,
      shortened: 'comparison',
    });
  });

  it('cuts both back to yesterday when both are in progress', () => {
    expect(alignComparison(thisMonth, thisYear, us(MID))).toEqual({
      main: { from: '2026-12-01', to: '2026-12-13' },
      comparison: { from: '2026-01-01', to: '2026-12-13' },
      inProgress: true,
      shortened: null,
    });
  });

  it('gives the period in progress its one day, on the second', () => {
    expect(alignComparison(thisMonth, lastMonth, us('2026-12-02'))).toMatchObject({
      main: { from: '2026-12-01', to: '2026-12-01' },
      comparison: { from: '2026-11-01', to: '2026-11-01' },
    });
  });

  it('counts months across two years', () => {
    const winter: Period = { type: 'range', from: '2026-11-01', to: '2027-02-28' };
    const autumn: Period = { type: 'range', from: '2026-07-01', to: '2026-10-31' };
    expect(alignComparison(winter, autumn, us('2027-02-11'))).toMatchObject({
      main: { from: '2026-11-01', to: '2027-02-10' },
      comparison: { from: '2026-07-01', to: '2026-10-10' },
    });
  });

  it('counts days when only one of them starts on a 1st', () => {
    const midMonth: Period = { type: 'range', from: '2026-10-15', to: '2026-11-30' };
    // The 13th day of each, where the calendar would say October 28 or November 13.
    expect(alignComparison(thisMonth, midMonth, us(MID)).comparison).toEqual({
      from: '2026-10-15',
      to: '2026-10-27',
    });
    const sinceMid: Period = { type: 'range', from: '2026-11-15', to: '2026-12-31' };
    const october: Period = { type: 'range', from: '2026-10-01', to: '2026-11-14' };
    expect(alignComparison(sinceMid, october, us(MID)).comparison).toEqual({
      from: '2026-10-01',
      to: '2026-10-29',
    });
  });

  it('leaves a period that has not begun as it is', () => {
    const nextYear: Period = { type: 'range', from: '2027-01-01', to: '2027-01-31' };
    expect(alignComparison(nextYear, lastMonth, us(MID))).toEqual({
      main: { from: '2027-01-01', to: '2027-01-31' },
      comparison: { from: '2026-11-01', to: '2026-11-30' },
      inProgress: false,
      shortened: null,
    });
  });

  it('leaves two finished periods as they are', () => {
    expect(alignComparison(lastMonth, twoMonthsAgo, us(MID))).toEqual({
      main: { from: '2026-11-01', to: '2026-11-30' },
      comparison: { from: '2026-10-01', to: '2026-10-31' },
      inProgress: false,
      shortened: null,
    });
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

  it('gives whole units, from ≤ to, ending today when clipped to date', async () => {
    await fc.assert(
      fc.property(relative, ctxArb, (period, ctx) => {
        const { from, to } = resolvePeriod(period, ctx);
        expect(from <= to).toBe(true);
        const unclipped = resolvePeriod({ ...period, toDate: false }, ctx);
        expect(unclipped.from).toBe(from);
        const reachesToday = period.offset + period.span - 1 === 0;
        if (period.toDate && reachesToday) {
          expect(to).toBe(ctx.today < unclipped.to ? ctx.today : unclipped.to);
        } else expect(to).toBe(unclipped.to);
        // Whole units: the day after the unclipped end starts the next unit.
        const next = addDays(unclipped.to, 1);
        if (period.unit === 'week') expect(weekday(next)).toBe(weekday(from));
        if (period.unit === 'month') expect(next.endsWith('-01')).toBe(true);
        if (period.unit === 'quarter') {
          expect(['01', '04', '07', '10']).toContain(from.slice(5, 7));
          expect(['01', '04', '07', '10']).toContain(next.slice(5, 7));
        }
        if (period.unit === 'year') {
          expect(from.slice(5)).toBe('01-01');
          expect(next.slice(5)).toBe('01-01');
        }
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

  it('ends the past n days today and spans n days', async () => {
    await fc.assert(
      fc.property(fc.integer({ min: 1, max: 548 }), ctxArb, (n, ctx) => {
        const { from, to } = resolvePeriod({ type: 'last_n_days', n }, ctx);
        expect(to).toBe(ctx.today);
        expect(daysBetween(from, to) + 1).toBe(n);
      }),
    );
  });
});
