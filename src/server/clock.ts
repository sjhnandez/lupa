import type { Clock } from '@/data/materialize';

type Env = Record<string, string | undefined>;

/**
 * The app's clock. End-to-end tests fix the date with LUPA_TODAY (YYYY-MM-DD) and
 * LUPA_ALLOW_TODAY_OVERRIDE=1 (plan 11.2); both are ignored on Vercel. Noon UTC falls on that date
 * in both datasets' time zones.
 */
export function appClock(env: Env = process.env): Clock {
  const today = env.LUPA_TODAY;
  if (!today || env.LUPA_ALLOW_TODAY_OVERRIDE !== '1' || env.VERCEL) return () => new Date();
  const fixed = new Date(`${today}T12:00:00Z`);
  // JavaScript reads 31 February as 3 March.
  if (Number.isNaN(fixed.getTime()) || fixed.toISOString().slice(0, 10) !== today) {
    throw new Error(`LUPA_TODAY is not a date: ${today}`);
  }
  return () => new Date(fixed);
}
