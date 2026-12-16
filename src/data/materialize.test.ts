import { afterEach, describe, expect, it, vi } from 'vitest';

import type { Db } from '@/db/client';

import { daysBetween } from '../core/dates';
import { WINDOW_DAYS } from '../core/period';
import {
  ENSURE_INTERVAL_MS,
  ensureDaysThrottled,
  localDate,
  resetEnsureThrottle,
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
  /** A database whose transaction answers like ensureDays, with the window's end. */
  const fakeDb = (outcome: 'ok' | 'fail' = 'ok') => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const transaction = vi.fn(async () => {
      await gate;
      if (outcome === 'fail') throw new Error('database down');
      return { to: '2026-12-13' }; // the window's end at t0, for both datasets
    });
    return { db: { transaction } as unknown as Db, transaction, release };
  };
  const t0 = new Date('2026-12-14T12:00:00Z');
  const at = (ms: number) => () => new Date(t0.getTime() + ms);
  const run = async (db: Db, datasetId: 'us' | 'co', clock: () => Date) => {
    const result = await ensureDaysThrottled(db, datasetId, clock);
    return result === null ? null : 'ran';
  };

  afterEach(() => {
    resetEnsureThrottle();
  });

  it('runs at most once per interval per dataset', async () => {
    const { db, transaction, release } = fakeDb();
    release();
    await expect(run(db, 'us', at(0))).resolves.toBe('ran');
    await expect(run(db, 'us', at(ENSURE_INTERVAL_MS - 1))).resolves.toBeNull();
    await expect(run(db, 'co', at(1))).resolves.toBe('ran');
    await expect(run(db, 'us', at(ENSURE_INTERVAL_MS))).resolves.toBe('ran');
    expect(transaction).toHaveBeenCalledTimes(3);
  });

  it('runs again as soon as the window moves at local midnight', async () => {
    const { db, transaction, release } = fakeDb();
    release();
    const beforeMidnight = () => new Date('2026-12-15T04:55:00Z'); // 23:55 in Bogotá
    const afterMidnight = () => new Date('2026-12-15T05:01:00Z'); // 00:01
    transaction.mockImplementation(() =>
      Promise.resolve({ to: windowFor('co', beforeMidnight()).to }),
    );
    await expect(run(db, 'co', beforeMidnight)).resolves.toBe('ran');
    await expect(run(db, 'co', () => new Date('2026-12-15T04:59:00Z'))).resolves.toBeNull();
    await expect(run(db, 'co', afterMidnight)).resolves.toBe('ran');
    expect(transaction).toHaveBeenCalledTimes(2);
  });

  it('makes callers that arrive during a run wait for it', async () => {
    const { db, transaction, release } = fakeDb();
    const first = ensureDaysThrottled(db, 'us', at(0));
    const second = ensureDaysThrottled(db, 'us', at(1));
    release();
    const [a, b] = await Promise.all([first, second]);
    expect(a).toEqual({ to: '2026-12-13' });
    expect(b).toBe(a);
    expect(transaction).toHaveBeenCalledTimes(1);
  });

  it("doesn't remember a failed run, so the next request tries again", async () => {
    const failing = fakeDb('fail');
    failing.release();
    await expect(ensureDaysThrottled(failing.db, 'us', at(0))).rejects.toThrow('database down');
    const { db, release } = fakeDb();
    release();
    await expect(run(db, 'us', at(1))).resolves.toBe('ran');
  });
});
