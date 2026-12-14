import { createHash, timingSafeEqual } from 'node:crypto';

/** Shorter secrets are treated as missing: a misconfigured cron fails closed. */
export const MIN_SECRET_LENGTH = 16;

/**
 * True when the Authorization header is exactly `Bearer <secret>`, as Vercel Cron sends it, and a
 * secret of at least MIN_SECRET_LENGTH characters is configured (plan 7.7). Both sides are hashed
 * before a constant-time comparison, so neither length nor content leaks through timing.
 */
export function isCronAuthorized(header: string | null, secret: string | undefined): boolean {
  if (secret === undefined || secret.length < MIN_SECRET_LENGTH || header === null) return false;
  const digest = (value: string) => createHash('sha256').update(value).digest();
  return timingSafeEqual(digest(header), digest(`Bearer ${secret}`));
}
