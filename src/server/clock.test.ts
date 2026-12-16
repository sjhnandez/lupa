import { afterEach, describe, expect, it, vi } from 'vitest';

import { CATALOGS, DATASET_IDS } from '@/data/catalog';
import { localDate } from '@/data/materialize';

import { appClock } from './clock';

const FIXED = { LUPA_TODAY: '2026-11-18', LUPA_ALLOW_TODAY_OVERRIDE: '1' };
const NOW = new Date('2026-12-16T15:30:00Z');

describe('appClock', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  const readAt = (env: Record<string, string | undefined>) => {
    vi.useFakeTimers({ now: NOW });
    return appClock(env)();
  };

  it('is the system clock by default, read at each call', () => {
    vi.useFakeTimers({ now: NOW });
    const clock = appClock({});
    expect(clock()).toEqual(NOW);
    vi.advanceTimersByTime(1000);
    expect(clock()).toEqual(new Date(NOW.getTime() + 1000));
  });

  it.each(DATASET_IDS)('fixes the local date of %s to LUPA_TODAY', (id) => {
    expect(localDate(CATALOGS[id].dataset.timeZone, readAt(FIXED))).toBe('2026-11-18');
  });

  it.each([
    ['without the permission', { LUPA_TODAY: '2026-11-18' }],
    ['with another value for it', { ...FIXED, LUPA_ALLOW_TODAY_OVERRIDE: 'true' }],
    ['on Vercel', { ...FIXED, VERCEL: '1' }],
    ['with no date', { ...FIXED, LUPA_TODAY: '' }],
  ])('ignores the override %s', (_, env) => {
    expect(readAt(env)).toEqual(NOW);
  });

  it.each(['18/11/2026', '2026-02-31', '2026-11-18T00:00:00Z'])(
    'refuses %s, rather than answering for another day',
    (today) => {
      expect(() => appClock({ ...FIXED, LUPA_TODAY: today })).toThrow(today);
    },
  );
});
