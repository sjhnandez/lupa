import { afterEach, describe, expect, it, vi } from 'vitest';

import type { Db } from '@/db/client';

import { daysBetween } from './generator/dates';
import {
  ENSURE_INTERVAL_MS,
  ensureDaysThrottled,
  localDate,
  resetEnsureThrottle,
  WINDOW_DAYS,
  windowFor,
} from './materialize';

describe('localDate', () => {
  it("gives the calendar date in the zone, not UTC's", () => {
    const at = new Date('2026-12-15T05:30:00Z');
    expect(localDate('UTC', at)).toBe('2026-12-15');
    expect(localDate('America/Chicago', at)).toBe('2026-12-14');
    expect(localDate('America/Bogota', at)).toBe('2026-12-15');
  });
});

describe('windowFor (plan 6.6)', () => {
  it('ends yesterday in the dataset time zone and spans 548 days', () => {
    const at = new Date('2026-12-15T05:30:00Z'); // 23:30 in Austin, 00:30 in Barranquilla
    expect(windowFor('us', at)).toEqual({ from: '2025-06-14', to: '2026-12-13' });
    expect(windowFor('co', at)).toEqual({ from: '2025-06-15', to: '2026-12-14' });
    const { from, to } = windowFor('us', at);
    expect(daysBetween(from, to) + 1).toBe(WINDOW_DAYS);
  });

  it('moves one day at local midnight', () => {
    expect(windowFor('co', new Date('2026-12-15T04:59:59Z')).to).toBe('2026-12-13');
    expect(windowFor('co', new Date('2026-12-15T05:00:00Z')).to).toBe('2026-12-14');
  });
});

describe('ensureDaysThrottled', () => {
  const fakeDb = (result: Promise<unknown>) => {
    const transaction = vi.fn(() => result);
    return { db: { transaction } as unknown as Db, transaction };
  };
  const t0 = new Date('2026-12-14T12:00:00Z');
  const later = (ms: number) => new Date(t0.getTime() + ms);

  afterEach(() => {
    resetEnsureThrottle();
  });

  it('runs at most once per interval per dataset', async () => {
    const { db, transaction } = fakeDb(Promise.resolve({ insertedDays: 0 }));
    await expect(ensureDaysThrottled(db, 'us', t0)).resolves.toEqual({ insertedDays: 0 });
    await expect(ensureDaysThrottled(db, 'us', later(ENSURE_INTERVAL_MS - 1))).resolves.toBeNull();
    await expect(ensureDaysThrottled(db, 'co', later(1))).resolves.toEqual({ insertedDays: 0 });
    await expect(ensureDaysThrottled(db, 'us', later(ENSURE_INTERVAL_MS))).resolves.toEqual({
      insertedDays: 0,
    });
    expect(transaction).toHaveBeenCalledTimes(3);
  });

  it("doesn't count a failed run, so the next request tries again", async () => {
    const failing = fakeDb(Promise.reject(new Error('database down'))).db;
    await expect(ensureDaysThrottled(failing, 'us', t0)).rejects.toThrow('database down');
    const { db } = fakeDb(Promise.resolve({ insertedDays: 548 }));
    await expect(ensureDaysThrottled(db, 'us', later(1))).resolves.toEqual({ insertedDays: 548 });
  });
});
