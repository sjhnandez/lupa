import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';

import { QueryTimeoutError } from '@/db/run-query';

import { answering, badRequest, cached, uncached } from './respond';

describe('cached', () => {
  it('lets the CDN keep the answer and the browser not', async () => {
    const response = cached({ a: 1 }, 60);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('public, max-age=0, s-maxage=60');
    expect(await response.json()).toEqual({ a: 1 });
  });
});

describe('uncached', () => {
  it('lets nobody keep the answer', async () => {
    const response = uncached({ a: 1 });
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({ a: 1 });
  });
});

describe('badRequest', () => {
  it('is a 400 that nothing caches, with a code and what is wrong', async () => {
    const problem = { code: 'unknown_merchant', path: 'filters.merchants.include.0', message: 'x' };
    const response = badRequest('invalid_spec', [problem]);
    expect(response.status).toBe(400);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({ error: 'invalid_spec', details: [problem] });
  });

  it('lists the first ten problems of many', async () => {
    const problems = Array.from({ length: 50 }, (_, i) => ({
      code: 'invalid_spec',
      path: String(i),
      message: '',
    }));
    const body = (await badRequest('invalid_spec', problems).json()) as { details: unknown[] };
    expect(body.details).toEqual(problems.slice(0, 10));
  });
});

describe('answering', () => {
  let log: MockInstance<typeof console.error>;
  beforeEach(() => {
    log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    log.mockRestore();
  });

  it('passes an answer through and logs nothing', async () => {
    const response = Response.json({});
    expect(await answering('api/x', () => Promise.resolve(response))).toBe(response);
    expect(log).not.toHaveBeenCalled();
  });

  it.each<[string, unknown, number, string]>([
    ['a query over the time limit', new QueryTimeoutError(), 504, 'query_timeout'],
    ['any other error', new Error('connect ECONNREFUSED 10.0.0.7'), 500, 'internal'],
    ['something thrown that is no error', 'odd', 500, 'internal'],
  ])('answers %s with a code alone, and logs the reason', async (_, thrown, status, code) => {
    const run = vi.fn<() => Promise<Response>>().mockRejectedValue(thrown);
    const response = await answering('api/x', run);
    expect(response.status).toBe(status);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({ error: code });
    expect(log).toHaveBeenCalledExactlyOnceWith(
      `api/x failed: ${thrown instanceof Error ? thrown.message : String(thrown)}`,
    );
  });
});
