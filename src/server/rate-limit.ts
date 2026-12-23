import { createHmac } from 'node:crypto';
import { isIP } from 'node:net';

import type { Db } from '@/db/client';
import { countRequest, type Counter } from '@/db/rate-limits';

import type { AiRoute } from './ai-config';

type Env = Record<string, string | undefined>;

/** Live calls one address may make (plan 7.8). */
export const LIMITS: Record<AiRoute, { hour: number; day: number }> = {
  ask: { hour: 10, day: 30 },
  explain: { hour: 20, day: 60 },
};
/** Live questions a day across everyone. */
export const QUESTIONS_A_DAY = 400;

const MIN_SECRET_LENGTH = 32;

/**
 * The key to hash addresses with. On Vercel a missing or short one is an error: without it, anyone who
 * saw a hash could find its address by trying them all. Elsewhere there are no visitors to protect.
 */
export function ipHashSecret(env: Env = process.env): string {
  const secret = env.IP_HASH_SECRET;
  if (secret !== undefined && secret.length >= MIN_SECRET_LENGTH) return secret;
  if (env.VERCEL) throw new Error('IP_HASH_SECRET is missing or too short.');
  return secret || 'not-a-secret';
}

/**
 * The address a request came from. Vercel writes both headers itself, over whatever the client sent
 * (https://vercel.com/docs/headers/request-headers).
 */
export function clientIp(headers: Headers): string | null {
  const header = headers.get('x-vercel-forwarded-for') ?? headers.get('x-forwarded-for');
  const [first = ''] = (header ?? '').split(',');
  const ip = first.trim().replace(/%.*/, '');
  return isIP(ip) === 0 ? null : ip;
}

/**
 * What counts as one visitor: an IPv4 address, or the first half of an IPv6 one. A single connection gets
 * all the addresses that share that half, and could use a new one for each question.
 */
function visitor(ip: string | null): string {
  if (ip === null) return 'unknown'; // they all share one limit
  if (isIP(ip) === 4) return ip;
  // The URL parser writes every address one way: lowercase, with "::" for the longest run of zeros.
  const canonical = new URL(`http://[${ip}]`).hostname.slice(1, -1);
  const mapped = /^::ffff:([0-9a-f]+):([0-9a-f]+)$/.exec(canonical);
  if (mapped) {
    const bytes = mapped.slice(1).flatMap((group) => {
      const value = parseInt(group, 16);
      return [value >> 8, value & 255];
    });
    return bytes.join('.');
  }
  const [head = [], tail = []] = canonical
    .split('::')
    .map((half) => half.split(':').filter(Boolean));
  const zeros = Array<string>(8 - head.length - tail.length).fill('0');
  return [...head, ...zeros, ...tail].slice(0, 4).join(':');
}

const hmac = (key: string | Buffer, value: string) => createHmac('sha256', key).update(value);

/** A visitor's hash for one UTC day. The next day's can't be matched to it without the secret. */
export function hashIp(ip: string | null, secret: string, now: Date): string {
  const today = hmac(secret, now.toISOString().slice(0, 10)).digest();
  return hmac(today, visitor(ip)).digest('hex');
}

function buckets(now: Date): { hour: string; day: string } {
  const stamp = now.toISOString().replace(/\D/g, '');
  return { hour: `h:${stamp.slice(0, 10)}`, day: `d:${stamp.slice(0, 8)}` };
}

/**
 * Rows of `ai_requests` for answers that were recorded or cached: an hour for one visitor, and a day for
 * everyone. The answers themselves have no limit, and neither do their lines in the log.
 */
export const FREE_ROWS = { hour: 60, day: 5000 };

/** Whether there is room for the row of such an answer. Counts it if so. */
export async function mayKeepRow(
  db: Db,
  { headers }: Request,
  now: Date = new Date(),
): Promise<boolean> {
  const { hour, day } = buckets(now);
  const visitorHash = hashIp(clientIp(headers), ipHashSecret(), now);
  const full = await countRequest(db, [
    { key: `row:${visitorHash}`, bucket: hour, limit: FREE_ROWS.hour },
    { key: 'row:everyone', bucket: day, limit: FREE_ROWS.day },
  ]);
  return full.length === 0;
}

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

export type RateLimited = {
  /** Whose limit it is: this visitor's, or everyone's together. */
  scope: 'visitor' | 'everyone';
  /** When the last of the full counters starts again. */
  resetsAt: Date;
  /** For the Retry-After header. */
  retryAfterSeconds: number;
};

/**
 * Counts a live request, or says until when there can be no more. A refused request isn't counted. Hours
 * and days are UTC's, like the buckets that src/db/retention.ts deletes after two days.
 */
export async function checkRateLimit(
  db: Db,
  route: AiRoute,
  ipHash: string,
  now: Date,
): Promise<RateLimited | null> {
  const { hour, day } = buckets(now);
  const own = `${route}:${ipHash}`;
  const everyone: Counter = { key: 'ask:everyone', bucket: day, limit: QUESTIONS_A_DAY };
  const full = await countRequest(db, [
    { key: own, bucket: hour, limit: LIMITS[route].hour },
    { key: own, bucket: day, limit: LIMITS[route].day },
    ...(route === 'ask' ? [everyone] : []),
  ]);
  if (full.length === 0) return null;

  const period = full.some((counter) => counter.bucket === day) ? DAY_MS : HOUR_MS;
  // Both periods start at multiples of their length since 1970, which began at midnight UTC.
  const resetsAt = new Date((Math.floor(now.getTime() / period) + 1) * period);
  return {
    scope: full.some((counter) => counter.key === own) ? 'visitor' : 'everyone',
    resetsAt,
    retryAfterSeconds: Math.ceil((resetsAt.getTime() - now.getTime()) / 1000),
  };
}
