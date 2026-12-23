import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  DUMMY_TOKEN,
  MAX_TOKEN,
  passesBotCheck,
  TEST_SECRET,
  TURNSTILE_TIMEOUT_MS,
  turnstileSecret,
} from './turnstile';

const SECRET = '0x4-a-real-secret';
const answering = (body: unknown, status = 200) =>
  vi.fn<typeof fetch>(() => Promise.resolve(Response.json(body, { status })));
/** A fetch that waits until its signal fires, as the real one does when nobody answers. */
const silent = () =>
  vi.fn<typeof fetch>(
    (_url, init) =>
      new Promise((_, reject) => {
        const stop = () => {
          reject(init?.signal?.reason as Error);
        };
        if (init?.signal?.aborted) stop();
        else init?.signal?.addEventListener('abort', stop);
      }),
  );

describe('passesBotCheck', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });
  const logged = () => vi.mocked(console.error).mock.calls.map(([line]) => String(line));

  it('asks Cloudflare about the token, the address and the secret', async () => {
    const fetcher = answering({ success: true, 'error-codes': [], hostname: 'lupa.example' });
    const visitor = { token: 'a-token', ip: '192.0.2.7' };
    expect(await passesBotCheck(visitor, { secret: SECRET, fetcher })).toBe(true);
    expect(fetcher).toHaveBeenCalledOnce();
    const [url, init] = fetcher.mock.calls[0] ?? [];
    expect(url).toBe('https://challenges.cloudflare.com/turnstile/v0/siteverify');
    expect(init?.method).toBe('POST');
    expect(Object.fromEntries(init?.body as URLSearchParams)).toEqual({
      secret: SECRET,
      response: 'a-token',
      remoteip: '192.0.2.7',
    });
    expect(logged()).toEqual([]);
  });

  it('leaves the address out when there is none', async () => {
    const fetcher = answering({ success: true });
    expect(await passesBotCheck({ token: 't', ip: null }, { secret: SECRET, fetcher })).toBe(true);
    const body = fetcher.mock.calls[0]?.[1]?.body as URLSearchParams;
    expect(body.has('remoteip')).toBe(false);
    // An answer without error codes has none to log.
    expect(logged()).toEqual([]);
  });

  it.each(['invalid-input-response', 'timeout-or-duplicate', 'missing-input-response'])(
    'refuses a token with %s, which is no news for the log',
    async (code) => {
      const fetcher = answering({ success: false, 'error-codes': [code] });
      const passed = await passesBotCheck({ token: 't', ip: null }, { secret: SECRET, fetcher });
      expect(passed).toBe(false);
      expect(logged()).toEqual([]);
    },
  );

  it('refuses when our side is wrong, and says so in the log without the secret', async () => {
    const codes = ['invalid-input-secret', 'timeout-or-duplicate', 'bad-request'];
    const fetcher = answering({ success: false, 'error-codes': codes }, 400);
    expect(await passesBotCheck({ token: 't', ip: null }, { secret: SECRET, fetcher })).toBe(false);
    expect(logged()).toEqual(['The bot check failed: invalid-input-secret, bad-request']);
  });

  it.each([undefined, '', 'x'.repeat(MAX_TOKEN + 1)])(
    'refuses a token that can not be one without asking (%#)',
    async (token) => {
      const fetcher = answering({ success: true });
      expect(await passesBotCheck({ token, ip: null }, { secret: SECRET, fetcher })).toBe(false);
      expect(fetcher).not.toHaveBeenCalled();
    },
  );

  it('accepts the longest token', async () => {
    const token = 'x'.repeat(MAX_TOKEN);
    const fetcher = answering({ success: true });
    expect(await passesBotCheck({ token, ip: null }, { secret: SECRET, fetcher })).toBe(true);
  });

  it.each<[string, () => typeof fetch, RegExp]>([
    ['is down', () => vi.fn(() => Promise.reject(new Error('ECONNREFUSED'))), /ECONNREFUSED/],
    ['answers a web page', () => vi.fn(() => Promise.resolve(new Response('<html>'))), /JSON/],
    ['answers something else', () => answering({ ok: true }), /success/],
  ])('refuses when Cloudflare %s, and logs it', async (_, fetcher, reason) => {
    const visitor = { token: 't', ip: null };
    expect(await passesBotCheck(visitor, { secret: SECRET, fetcher: fetcher() })).toBe(false);
    expect(logged()).toEqual([expect.stringMatching(/^The bot check failed: /)]);
    expect(logged()[0]).toMatch(reason);
    expect(logged()[0]).not.toContain(SECRET);
  });

  it('refuses when Cloudflare takes too long', async () => {
    const timeout = vi
      .spyOn(AbortSignal, 'timeout')
      .mockReturnValue(AbortSignal.abort(new Error('too slow')));
    for (const signal of [undefined, new AbortController().signal]) {
      const visitor = { token: 't', ip: null, ...(signal && { signal }) };
      expect(await passesBotCheck(visitor, { secret: SECRET, fetcher: silent() })).toBe(false);
    }
    expect(timeout).toHaveBeenCalledWith(TURNSTILE_TIMEOUT_MS);
    expect(logged()).toEqual(Array(2).fill('The bot check failed: too slow'));
  });

  it('stops, without a word in the log, when the visitor leaves', async () => {
    const leaving = new AbortController();
    const visitor = { token: 't', ip: null, signal: leaving.signal };
    const passed = passesBotCheck(visitor, { secret: SECRET, fetcher: silent() });
    leaving.abort();
    expect(await passed).toBe(false);
    expect(logged()).toEqual([]);
  });

  it('refuses everyone without a secret, and says why', async () => {
    const fetcher = answering({ success: true });
    expect(await passesBotCheck({ token: 't', ip: null }, { secret: null, fetcher })).toBe(false);
    expect(fetcher).not.toHaveBeenCalled();
    expect(logged()).toEqual([expect.stringContaining('TURNSTILE_SECRET_KEY')]);
  });
});

describe('passesBotCheck with a test secret', () => {
  const fetcher = vi.fn<typeof fetch>();
  const visitor = { token: DUMMY_TOKEN, ip: '192.0.2.7' };

  it.each([
    [TEST_SECRET, true],
    ['2x0000000000000000000000000000000AA', false],
    ['3x0000000000000000000000000000000AA', false],
  ])('answers for %s as Cloudflare would (%s), without asking it', async (secret, passes) => {
    expect(await passesBotCheck(visitor, { secret, fetcher })).toBe(passes);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('still wants a token, and only the dummy one, as Cloudflare does', async () => {
    for (const token of [undefined, 'a-real-token', 'XXXX.DUMMY.TOKEN.XXXY']) {
      expect(await passesBotCheck({ token, ip: null }, { secret: TEST_SECRET, fetcher })).toBe(
        false,
      );
    }
    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe('turnstileSecret', () => {
  it('is the test one by default, except in production', () => {
    // From https://developers.cloudflare.com/turnstile/troubleshooting/testing/
    expect(TEST_SECRET).toBe('1x0000000000000000000000000000000AA');
    expect(turnstileSecret({})).toBe(TEST_SECRET);
    expect(turnstileSecret({ TURNSTILE_SECRET_KEY: '', VERCEL_ENV: 'preview' })).toBe(TEST_SECRET);
    expect(turnstileSecret({ TURNSTILE_SECRET_KEY: SECRET })).toBe(SECRET);
  });

  it('is never a test one in production, where it would let every bot in', () => {
    const production = (TURNSTILE_SECRET_KEY?: string) =>
      turnstileSecret({ VERCEL_ENV: 'production', TURNSTILE_SECRET_KEY });
    expect(production()).toBeNull();
    expect(production('')).toBeNull();
    expect(production(TEST_SECRET)).toBeNull();
    expect(production('3x0000000000000000000000000000000AA')).toBeNull();
    expect(production(SECRET)).toBe(SECRET);
    // Only the whole secret makes a test one.
    expect(production(`${TEST_SECRET}x`)).toBe(`${TEST_SECRET}x`);
    expect(production(`0${TEST_SECRET}`)).toBe(`0${TEST_SECRET}`);
  });
});
