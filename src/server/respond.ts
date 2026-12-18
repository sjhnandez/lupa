import { QueryTimeoutError } from '@/db/run-query';

import { reasonFor } from '@/db/reason';

/**
 * Answers of the read routes (plan 7.7): JSON either way, with a code in `error` when something
 * went wrong. Only successes are cached, by Vercel's CDN and not by the browser; each deployment
 * has a cache of its own.
 */

export type ErrorCode = 'invalid_request' | 'invalid_spec' | 'query_timeout' | 'internal';

/** What is wrong and where, for `invalid_request` and `invalid_spec`. */
export type Problem = { code: string; path: string; message: string };

export type ErrorBody = { error: ErrorCode; details?: Problem[] };

/** A 4 KB spec can hold thousands of mistakes; the first few are enough to act on. */
const MAX_PROBLEMS = 10;

export function cached(body: unknown, seconds: number): Response {
  return Response.json(body, {
    headers: { 'Cache-Control': `public, max-age=0, s-maxage=${seconds}` },
  });
}

/** An answer that the next request may improve on. */
export function uncached(body: unknown): Response {
  return Response.json(body, { headers: { 'Cache-Control': 'no-store' } });
}

function failure(status: number, body: ErrorBody): Response {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

export function badRequest(
  error: 'invalid_request' | 'invalid_spec',
  problems: readonly Problem[],
): Response {
  return failure(400, { error, details: problems.slice(0, MAX_PROBLEMS) });
}

/**
 * Runs a handler and turns what it throws into an answer. The reason goes to the log and not to
 * the caller: a database error can quote the statement or the host.
 */
export async function answering(route: string, run: () => Promise<Response>): Promise<Response> {
  try {
    return await run();
  } catch (error) {
    console.error(`${route} failed: ${reasonFor(error)}`);
    return error instanceof QueryTimeoutError
      ? failure(504, { error: 'query_timeout' })
      : failure(500, { error: 'internal' });
  }
}
