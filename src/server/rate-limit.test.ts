import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { Db } from '@/db/client';
import type { Counter } from '@/db/rate-limits';

const mocks = vi.hoisted(() => ({ countRequest: vi.fn() }));
vi.mock('@/db/rate-limits', () => ({ countRequest: mocks.countRequest }));

const { checkRateLimit, clientIp, hashIp, ipHashSecret } = await import('./rate-limit');

const SECRET = 'a-secret-of-at-least-32-characters';
const NOON = new Date('2026-12-17T12:20:30.500Z');
const hash = (ip: string | null, secret = SECRET, now = NOON) => hashIp(ip, secret, now);

describe('clientIp', () => {
  it("reads Vercel's header first, then the usual one", () => {
    const both = { 'x-vercel-forwarded-for': '192.0.2.1', 'x-forwarded-for': '192.0.2.2' };
    expect(clientIp(new Headers(both))).toBe('192.0.2.1');
    expect(clientIp(new Headers({ 'x-forwarded-for': ' 192.0.2.2 , 10.0.0.1' }))).toBe('192.0.2.2');
    expect(clientIp(new Headers({ 'x-forwarded-for': 'fe80::1%eth0' }))).toBe('fe80::1');
  });

  it.each<[Record<string, string>]>([
    [{}],
    [{ 'x-forwarded-for': '' }],
    [{ 'x-forwarded-for': 'unknown, 192.0.2.2' }],
  ])('has none for %j', (headers) => {
    expect(clientIp(new Headers(headers))).toBeNull();
  });
});

describe('hashIp', () => {
  it('is the same all day and another the next', () => {
    const at = (time: string) => hash('192.0.2.1', SECRET, new Date(time));
    expect(at('2026-12-17T00:00:00Z')).toBe(at('2026-12-17T23:59:59.999Z'));
    expect(at('2026-12-18T00:00:00Z')).not.toBe(at('2026-12-17T23:59:59.999Z'));
  });

  it('depends on the secret, and gives nothing away', () => {
    expect(hash('192.0.2.1')).toMatch(/^[0-9a-f]{64}$/);
    expect(hash('192.0.2.1', `${SECRET}!`)).not.toBe(hash('192.0.2.1'));
  });

  it('tells IPv4 addresses apart, also when written as IPv6', () => {
    expect(hash('192.0.2.1')).not.toBe(hash('192.0.2.2'));
    expect(hash('::ffff:192.0.2.1')).toBe(hash('192.0.2.1'));
    expect(hash('::ffff:c000:201')).toBe(hash('192.0.2.1'));
  });

  it('takes all the IPv6 addresses of a connection as one visitor', () => {
    const home = hash('2001:db8:1:2::1');
    for (const ip of ['2001:DB8:1:2:ffff:ffff:ffff:ffff', '2001:0db8:0001:0002:0:0:0:9']) {
      expect(hash(ip), ip).toBe(home);
    }
    expect(hash('2001:db8:1:3::1')).not.toBe(home);
    // Zeros that "::" hides on either side of the middle.
    expect(hash('2001:db8::1')).toBe(hash('2001:db8:0:0:1::'));
    expect(hash('2001:db8::1')).not.toBe(hash('2001:db8:0:1::'));
    expect(hash('::1')).toBe(hash('0:0:0:0:5::'));
    expect(hash('2001::3:4:5:6:7:8')).toBe(hash('2001:0:3:4::'));
    // "::" takes the place of as many zeros as are missing, with groups on both sides of it.
    expect(hash('1::4:5:6:7:8')).toBe(hash('1:0:0:4::'));
    expect(hash('1::4:5:6:7:8')).not.toBe(hash('1::'));
    // Where one group ends and the next begins counts.
    expect(hash('2001:db8:1:23::')).not.toBe(hash('2001:db8:12:3::'));
    // It only begins like an IPv4 address written as IPv6.
    expect(hash('::ffff:c000:201:5')).toBe(hash('::5'));
    // It only ends like an IPv4 address.
    expect(hash('2001:db8::ffff:192.0.2.1')).not.toBe(hash('192.0.2.1'));
  });

  it('gives everyone without an address the same one', () => {
    expect(hash(null)).toBe(hash(null));
    expect(hash(null)).not.toBe(hash('0.0.0.0'));
  });
});

describe('ipHashSecret', () => {
  it('needs a long one on Vercel', () => {
    expect(ipHashSecret({ VERCEL: '1', IP_HASH_SECRET: 'x'.repeat(32) })).toBe('x'.repeat(32));
    for (const IP_HASH_SECRET of [undefined, '', 'x'.repeat(31)]) {
      expect(() => ipHashSecret({ VERCEL: '1', IP_HASH_SECRET })).toThrow('IP_HASH_SECRET');
      expect(ipHashSecret({ IP_HASH_SECRET })).not.toBe('');
    }
  });

  it('never repeats a short one in the error', () => {
    const short = () => ipHashSecret({ VERCEL: '1', IP_HASH_SECRET: 'hunter2' });
    expect(short).toThrow(/^IP_HASH_SECRET is missing or too short\.$/);
  });
});

describe('checkRateLimit', () => {
  const db = { the: 'database' } as unknown as Db;
  /** The next request finds these counters full, by their place in the list. */
  const full = (...which: number[]) => {
    mocks.countRequest.mockImplementationOnce((_db: Db, all: Counter[]) =>
      Promise.resolve(which.map((i) => all[i])),
    );
  };
  beforeEach(() => {
    mocks.countRequest.mockReset().mockResolvedValue([]);
  });

  it('counts a question for the hour, the day and everyone', async () => {
    expect(await checkRateLimit(db, 'ask', 'abc', NOON)).toBeNull();
    expect(mocks.countRequest).toHaveBeenCalledExactlyOnceWith(db, [
      { key: 'ask:abc', bucket: 'h:2026121712', limit: 10 },
      { key: 'ask:abc', bucket: 'd:20261217', limit: 30 },
      { key: 'ask:everyone', bucket: 'd:20261217', limit: 400 },
    ]);
  });

  it('counts explanations apart, with limits of their own', async () => {
    expect(await checkRateLimit(db, 'explain', 'abc', NOON)).toBeNull();
    expect(mocks.countRequest).toHaveBeenCalledExactlyOnceWith(db, [
      { key: 'explain:abc', bucket: 'h:2026121712', limit: 20 },
      { key: 'explain:abc', bucket: 'd:20261217', limit: 60 },
    ]);
  });

  it('says when the hour is over', async () => {
    full(0);
    expect(await checkRateLimit(db, 'ask', 'abc', NOON)).toEqual({
      scope: 'visitor',
      resetsAt: new Date('2026-12-17T13:00:00Z'),
      retryAfterSeconds: 39 * 60 + 30, // 29.5 seconds, rounded up
    });
  });

  it.each<[string, number[], 'visitor' | 'everyone']>([
    ['the day', [1], 'visitor'],
    ['the hour and the day', [0, 1], 'visitor'],
    ["everyone's day", [2], 'everyone'],
    ["the hour and everyone's day", [0, 2], 'visitor'],
  ])('says when the day is over, for %s', async (_, which, scope) => {
    full(...which);
    expect(await checkRateLimit(db, 'ask', 'abc', NOON)).toEqual({
      scope,
      resetsAt: new Date('2026-12-18T00:00:00Z'),
      retryAfterSeconds: 11 * 3600 + 39 * 60 + 30,
    });
  });

  it('never tells anyone to retry at once', async () => {
    const at = async (time: string) => {
      full(0);
      return (await checkRateLimit(db, 'ask', 'abc', new Date(time)))?.retryAfterSeconds;
    };
    expect(await at('2026-12-17T12:59:59.999Z')).toBe(1);
    expect(await at('2026-12-17T13:00:00.000Z')).toBe(3600);
  });
});
