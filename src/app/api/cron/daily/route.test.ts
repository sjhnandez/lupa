import { DrizzleQueryError } from 'drizzle-orm/errors';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  ensureDays: vi.fn(),
  applyRetention: vi.fn(),
  closeBudgetDays: vi.fn(),
  sharedDb: vi.fn(() => ({ fake: 'db' })),
}));

vi.mock('@/data/materialize', () => ({ ensureDays: mocks.ensureDays }));
vi.mock('@/db/retention', () => ({ applyRetention: mocks.applyRetention }));
vi.mock('@/db/ai-budget', () => ({ closeBudgetDays: mocks.closeBudgetDays }));
vi.mock('@/db/client', () => ({ sharedDb: mocks.sharedDb }));

const { GET } = await import('./route');

const SECRET = 'a-cron-secret-of-32-characters!!';
const request = (authorization?: string) =>
  new Request('https://lupa.example/api/cron/daily', {
    headers: authorization === undefined ? {} : { authorization },
  });

describe('GET /api/cron/daily', () => {
  beforeEach(() => {
    vi.stubEnv('CRON_SECRET', SECRET);
    mocks.ensureDays.mockImplementation((_db: unknown, datasetId: string) =>
      Promise.resolve({ datasetId, insertedDays: 1 }),
    );
    mocks.applyRetention.mockResolvedValue({ aiRequests: 3, aiCache: 2, rateLimits: 1 });
    mocks.closeBudgetDays.mockResolvedValue({ closed: 1 });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  it.each([undefined, 'Bearer wrong-secret-of-enough-length', SECRET])(
    'answers 401 and touches nothing for authorization %j',
    async (authorization) => {
      const response = await GET(request(authorization));
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: 'unauthorized' });
      expect(mocks.sharedDb).not.toHaveBeenCalled();
      expect(mocks.ensureDays).not.toHaveBeenCalled();
      expect(mocks.applyRetention).not.toHaveBeenCalled();
      expect(mocks.closeBudgetDays).not.toHaveBeenCalled();
    },
  );

  it('answers 401 when CRON_SECRET is not set, even to "Bearer undefined"', async () => {
    vi.stubEnv('CRON_SECRET', undefined);
    const response = await GET(request('Bearer undefined'));
    expect(response.status).toBe(401);
    expect(mocks.ensureDays).not.toHaveBeenCalled();
  });

  it('materializes both datasets, closes past days of the budget and applies retention', async () => {
    const response = await GET(request(`Bearer ${SECRET}`));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      steps: [
        { step: 'materialize:us', ok: true, result: { datasetId: 'us', insertedDays: 1 } },
        { step: 'materialize:co', ok: true, result: { datasetId: 'co', insertedDays: 1 } },
        { step: 'budget', ok: true, result: { closed: 1 } },
        { step: 'retention', ok: true, result: { aiRequests: 3, aiCache: 2, rateLimits: 1 } },
      ],
      failed: [],
    });
    expect(mocks.ensureDays).toHaveBeenCalledTimes(2);
    expect(mocks.ensureDays).toHaveBeenNthCalledWith(1, { fake: 'db' }, 'us');
    expect(mocks.ensureDays).toHaveBeenNthCalledWith(2, { fake: 'db' }, 'co');
    expect(mocks.closeBudgetDays).toHaveBeenCalledWith({ fake: 'db' });
    expect(mocks.applyRetention).toHaveBeenCalledWith({ fake: 'db' });
  });

  it('runs every step when one fails, logs it, and answers 500 naming it', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mocks.ensureDays.mockRejectedValueOnce(
      new DrizzleQueryError('insert into t values ($1)', ['a-value'], new Error('us broke')),
    );
    const response = await GET(request(`Bearer ${SECRET}`));
    expect(response.status).toBe(500);
    const body = (await response.json()) as {
      failed: string[];
      steps: { step: string; ok: boolean }[];
    };
    expect(body.failed).toEqual(['materialize:us']);
    expect(body.steps.map((s) => [s.step, s.ok])).toEqual([
      ['materialize:us', false],
      ['materialize:co', true],
      ['budget', true],
      ['retention', true],
    ]);
    expect(log).toHaveBeenCalledWith('cron/daily: materialize:us failed: us broke');
    log.mockRestore();
  });
});
