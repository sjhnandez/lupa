import type { AiErrorCode } from '@/ai-contract/errors';

import type { RateLimited } from './rate-limit';

/**
 * Why /api/ask or /api/explain has no answer (plan 7.8). The interface has a fixed message for each
 * (plan 4.6). `no_data`: no transactions match, so there is nothing to explain. As JSON with a status, or as the last event of a stream that had already begun.
 */
export type AiFailure =
  | {
      error:
        | 'ai_disabled'
        | 'no_data'
        | 'bot_check_failed'
        | 'ai_busy'
        | 'ai_timeout'
        | 'ai_refused'
        | 'invalid_output'
        | 'ai_failed'
        | 'aborted';
    }
  | {
      error: 'rate_limited';
      /** Whose limit it is: this visitor's, or everyone's together. */
      scope: RateLimited['scope'];
      /** When to try again, as an ISO date and time. */
      resetsAt: string;
    }
  | { error: 'budget_exhausted'; period: 'day' | 'month' };

const STATUS: Record<AiFailure['error'], number> = {
  ai_disabled: 503,
  no_data: 404,
  bot_check_failed: 403,
  rate_limited: 429,
  budget_exhausted: 503,
  ai_busy: 503,
  ai_timeout: 504,
  ai_refused: 422,
  invalid_output: 502,
  ai_failed: 502,
  aborted: 499, // nobody is there to read it; the name nginx gave it is for the platform's log
};

/** What the AI module reports, as the visitor is told. `rate_limited` is Anthropic's limit, not theirs. */
const FROM_MODULE: Record<AiErrorCode, AiFailure> = {
  timeout: { error: 'ai_timeout' },
  rate_limited: { error: 'ai_busy' },
  overloaded: { error: 'ai_busy' },
  refused: { error: 'ai_refused' },
  invalid_output: { error: 'invalid_output' },
  aborted: { error: 'aborted' },
  upstream: { error: 'ai_failed' },
};
export const failureFor = (code: AiErrorCode): AiFailure => FROM_MODULE[code];

export function failed(failure: AiFailure, headers: Record<string, string> = {}): Response {
  return Response.json(failure, {
    status: STATUS[failure.error],
    headers: { 'Cache-Control': 'no-store', ...headers },
  });
}

export function rateLimited({ scope, resetsAt, retryAfterSeconds }: RateLimited): Response {
  return failed(
    { error: 'rate_limited', scope, resetsAt: resetsAt.toISOString() },
    { 'Retry-After': String(retryAfterSeconds) },
  );
}
