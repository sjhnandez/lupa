import { z } from 'zod';

import { reasonFor } from '@/db/reason';

type Env = Record<string, string | undefined>;

/**
 * Cloudflare Turnstile's check on the server (plan 7.8, ADR 0008): whether the token that the widget
 * gave the browser is real, unused and less than five minutes old.
 * https://developers.cloudflare.com/turnstile/get-started/server-side-validation/
 */
const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

/** Cloudflare's public test secret that accepts every test token, for everywhere but production. */
export const TEST_SECRET = '1x0000000000000000000000000000000AA';
/**
 * Cloudflare's test secrets: `1x…AA` passes the dummy token that test sitekeys give, `2x…AA` always fails,
 * `3x…AA` says the token was spent. A test secret rejects every real token.
 * https://developers.cloudflare.com/turnstile/troubleshooting/testing/
 */
const IS_TEST_SECRET = /^[123]x0+AA$/;
export const DUMMY_TOKEN = 'XXXX.DUMMY.TOKEN.XXXX';

export const MAX_TOKEN = 2048;
export const TURNSTILE_TIMEOUT_MS = 5000;

const Answer = z.object({
  success: z.boolean(),
  'error-codes': z.array(z.string()).default([]),
});

/** What is wrong with the visitor's token. Any other code is a problem on our side or Cloudflare's. */
const TOKEN_CODES = new Set([
  'missing-input-response',
  'invalid-input-response',
  'timeout-or-duplicate',
]);

/** The secret to check with, or null in production when there is no real one. */
export function turnstileSecret(env: Env = process.env): string | null {
  const secret = env.TURNSTILE_SECRET_KEY;
  if (env.VERCEL_ENV !== 'production') return secret || TEST_SECRET;
  return secret && !IS_TEST_SECRET.test(secret) ? secret : null;
}

/**
 * True when Cloudflare accepts the token. Everything else is a no, an outage included: without the bot
 * check, changing addresses would be enough to spend the budget. What isn't the visitor's doing goes to
 * the log.
 */
export async function passesBotCheck(
  { token, ip, signal }: { token: string | undefined; ip: string | null; signal?: AbortSignal },
  {
    secret = turnstileSecret(),
    fetcher = fetch,
  }: { secret?: string | null; fetcher?: typeof fetch } = {},
): Promise<boolean> {
  if (!token || token.length > MAX_TOKEN) return false;
  if (secret === null) {
    console.error('The bot check needs a real TURNSTILE_SECRET_KEY in production.');
    return false;
  }
  // A test secret's answer is known without asking, so local runs and tests never call Cloudflare (plan
  // 10.1). Production never has one (turnstileSecret).
  if (IS_TEST_SECRET.test(secret)) return secret.startsWith('1') && token === DUMMY_TOKEN;
  const timeout = AbortSignal.timeout(TURNSTILE_TIMEOUT_MS);
  try {
    const response = await fetcher(SITEVERIFY_URL, {
      method: 'POST',
      body: new URLSearchParams({
        secret,
        response: token,
        ...(ip === null ? {} : { remoteip: ip }),
      }),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    // Refusals come with a JSON body too, whatever the status.
    const answer = Answer.parse(await response.json());
    const ours = answer['error-codes'].filter((code) => !TOKEN_CODES.has(code));
    if (ours.length > 0) console.error(`The bot check failed: ${ours.join(', ')}`);
    return answer.success;
  } catch (error) {
    if (!signal?.aborted) console.error(`The bot check failed: ${reasonFor(error)}`);
    return false;
  }
}
