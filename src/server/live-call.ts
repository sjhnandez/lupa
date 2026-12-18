import { ABORT_MS, EXPLAIN_LIMITS, PARSE_LIMITS } from '@/ai-contract/checks';
import { AiError, type AiErrorCode } from '@/ai-contract/errors';
import { TraceSchema } from '@/ai-contract/schemas';
import type { Trace } from '@/ai-contract/types';
import { costUsd } from '@/core/pricing';
import type { Clock } from '@/data/materialize';
import { reserveBudget, settleBudget, type Reservation } from '@/db/ai-budget';
import type { Db, PooledDb } from '@/db/client';

import { RESERVE_USD, type AiConfig, type AiRoute } from './ai-config';
import { failed, rateLimited, type AiFailure } from './ai-failure';
import { logTurnedAway } from './ai-log';
import type { Registered } from './ai-registry';
import { checkRateLimit, clientIp, hashIp, ipHashSecret } from './rate-limit';
import { reasonFor } from '@/db/reason';
import type { passesBotCheck } from './turnstile';

/**
 * What /api/ask and /api/explain share around a call that costs money (plan 7.8): who may make one, when
 * it must stop, and what it is charged.
 */

/** What the routes work with besides the request. Tests bring their own. */
export type AiDeps = {
  db: PooledDb;
  registered: Registered;
  /** For the dataset's date, which tests fix. Limits, the budget and the cache go by the real time. */
  clock: Clock;
  botCheck: typeof passesBotCheck;
  /** Lets work finish after the response, or after the visitor has left: `after` from next/server. */
  keepAlive: (work: Promise<unknown>) => void;
  timeoutMs?: number;
};

/** How long a call may take. The contract holds the module to the same time. */
const TIMEOUT_MS: Record<AiRoute, number> = { ask: PARSE_LIMITS.ms, explain: EXPLAIN_LIMITS.ms };

const NOTHING_USED: Trace = { calls: [], toolCalls: [], repairs: 0 };

export type Admitted =
  | { ok: true; ipHash: string; reservation: Reservation }
  /** `stored` is for the log: this one got past the limits, so there can't be too many of them. */
  | { ok: false; response: Response; stored?: { ipHash: string; error: AiFailure['error'] } };

/** Steps 5 to 7: the bot check, the limits and the budget. Whoever passes has money set aside. */
export async function admit(
  { db, botCheck }: Pick<AiDeps, 'db' | 'botCheck'>,
  route: AiRoute,
  { request, token, requestId }: { request: Request; token: string | undefined; requestId: string },
  caps: AiConfig['caps'],
): Promise<Admitted> {
  const { signal, headers } = request;
  const ip = clientIp(headers);
  if (!(await botCheck({ token, ip, signal }))) {
    logTurnedAway(requestId, route, 'bot_check_failed');
    return { ok: false, response: failed({ error: 'bot_check_failed' }) };
  }
  const now = new Date();
  const ipHash = hashIp(ip, ipHashSecret(), now);
  const limited = await checkRateLimit(db, route, ipHash, now);
  if (limited) {
    logTurnedAway(requestId, route, `rate_limited: ${limited.scope}`);
    return { ok: false, response: rateLimited(limited) };
  }
  const reserved = await reserveBudget(db, RESERVE_USD[route], caps, now);
  if (!reserved.ok) {
    return {
      ok: false,
      response: failed({ error: 'budget_exhausted', period: reserved.exhausted }),
      stored: { ipHash, error: 'budget_exhausted' },
    };
  }
  // Whoever has left by now costs nothing: nobody has called the module yet.
  if (signal.aborted) {
    await settle(db, reserved.reservation, NOTHING_USED);
    return {
      ok: false,
      response: failed({ error: 'aborted' }),
      stored: { ipHash, error: 'aborted' },
    };
  }
  return { ok: true, ipHash, reservation: reserved.reservation };
}

/**
 * Waits for a module, but not for ever: once the signal fires, it has ABORT_MS to stop and say what it used.
 * That time is counted once, however many times `wait` is called. Call `end` when done.
 */
export function patience(signal: AbortSignal, graceMs: number = ABORT_MS) {
  let timer: NodeJS.Timeout | undefined;
  let stop: () => void = () => undefined;
  const gaveUp = new Promise<never>((_, reject) => {
    stop = () => {
      timer = setTimeout(() => {
        reject(new AiError('aborted', `still running ${String(graceMs)} ms after its signal`));
      }, graceMs);
    };
    if (signal.aborted) stop();
    else signal.addEventListener('abort', stop, { once: true });
  });
  // It may run out while nobody waits.
  gaveUp.catch(() => undefined);
  return {
    wait: <T>(work: Promise<T>): Promise<T> => Promise.race([work, gaveUp]),
    end: () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', stop);
    },
  };
}

/** The same for a module that answers once. */
export async function untilStopped<T>(
  work: Promise<T>,
  signal: AbortSignal,
  graceMs?: number,
): Promise<T> {
  const { wait, end } = patience(signal, graceMs);
  try {
    return await wait(work);
  } finally {
    end();
  }
}

/** The signal of one call, and what a failure under it means. */
export function callLimit(route: AiRoute, visitor: AbortSignal, timeoutMs = TIMEOUT_MS[route]) {
  const timeout = AbortSignal.timeout(timeoutMs);
  return {
    signal: AbortSignal.any([visitor, timeout]),
    codeFor: (error: unknown): AiErrorCode => {
      if (visitor.aborted) return 'aborted';
      if (error instanceof AiError && error.code !== 'aborted') {
        if (error.code === 'upstream') console.error(`api/${route}: ${reasonFor(error)}`);
        return error.code;
      }
      if (timeout.aborted) return 'timeout';
      // Not an AiError, or an abort that nobody asked for: the module broke its contract.
      console.error(`api/${route}: the AI module failed: ${reasonFor(error)}`);
      return 'upstream';
    },
    /** For a module that ended without an error, but also without an answer that can be used. */
    codeForNothing: (): AiErrorCode =>
      visitor.aborted ? 'aborted' : timeout.aborted ? 'timeout' : 'invalid_output',
  };
}

/** What a call used, if it says so in a way that can be read. */
export const readTrace = (value: unknown): Trace | undefined => TraceSchema.safeParse(value).data;

/** The trace on something a module returned or threw, if it has one that can be read. */
export const traceIn = (value: unknown): Trace | undefined =>
  readTrace(
    typeof value === 'object' && value !== null && 'trace' in value ? value.trace : undefined,
  );

/**
 * Step 10: the budget counts what the call cost, or everything set aside when there is no trace to tell.
 * Returns what it counted. If that can't be written, the reservation stays, and the daily cron counts it
 * as spent.
 */
export async function settle(
  db: Db,
  reservation: Reservation,
  trace: Trace | undefined,
): Promise<number> {
  const usd = trace ? costUsd(trace.calls) : reservation.usd;
  try {
    await settleBudget(db, reservation, usd);
  } catch (error) {
    console.error(`A reservation wasn't settled: ${reasonFor(error)}`);
  }
  return usd;
}

/** Keeps an answer for the next visitor. Not being able to is no reason to fail this one. */
export async function tryToCache(write: Promise<void>): Promise<void> {
  try {
    await write;
  } catch (error) {
    console.error(`An answer wasn't cached: ${reasonFor(error)}`);
  }
}
