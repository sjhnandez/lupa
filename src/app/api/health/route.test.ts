import { afterEach, describe, expect, it, vi } from 'vitest';

import { GET } from './route';

// The other half, with a database that answers, is in src/app/api/api.int.test.ts.
describe('GET /api/health without a database', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('answers 503, says what is down, and keeps the reason to the log', async () => {
    vi.stubEnv('VERCEL', undefined);
    vi.stubEnv('DATABASE_URL', 'postgres://someone:a-password@127.0.0.1:1/lupa');
    vi.stubEnv('AI_IMPL', 'fake');
    vi.stubEnv('AI_ENABLED', undefined);
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const response = await GET();
    expect(response.status).toBe(503);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({
      status: 'down',
      database: 'unreachable',
      ai: { implementation: 'fake', configured: true, enabled: false },
      budget: 'unknown',
    });
    expect(log).toHaveBeenCalledOnce();
    expect(log.mock.calls[0]?.[0]).toMatch(/^api\/health: .*ECONNREFUSED/);
    expect(log.mock.calls[0]?.[0]).not.toContain('a-password');
  });
});
