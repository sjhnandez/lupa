import { describe, expect, it } from 'vitest';

import { failed, failureFor, rateLimited, type AiFailure } from './ai-failure';

describe('failed', () => {
  // The table of plan 7.8.
  it.each<[AiFailure, number]>([
    [{ error: 'ai_disabled' }, 503],
    [{ error: 'no_data' }, 404],
    [{ error: 'bot_check_failed' }, 403],
    [{ error: 'budget_exhausted', period: 'month' }, 503],
    [failureFor('timeout'), 504],
    [failureFor('rate_limited'), 503],
    [failureFor('overloaded'), 503],
    [failureFor('refused'), 422],
    [failureFor('invalid_output'), 502],
    [failureFor('upstream'), 502],
    [failureFor('aborted'), 499],
  ])('answers %o with %i, and no cache keeps it', async (failure, status) => {
    const response = failed(failure);
    expect(response.status).toBe(status);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual(failure);
  });

  it("tells Anthropic's limit from the visitor's", async () => {
    expect(failureFor('rate_limited')).toEqual({ error: 'ai_busy' });
    const response = rateLimited({
      scope: 'everyone',
      resetsAt: new Date('2026-12-18T00:00:00Z'),
      retryAfterSeconds: 41_400,
    });
    expect(response.status).toBe(429);
    expect(response.headers.get('retry-after')).toBe('41400');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({
      error: 'rate_limited',
      scope: 'everyone',
      resetsAt: '2026-12-18T00:00:00.000Z',
    });
  });
});
