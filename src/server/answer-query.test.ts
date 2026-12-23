import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { CompiledQuery } from '@/core/compile';
import type { QuerySpec } from '@/core/spec';
import type { PooledDb } from '@/db/client';

const mocks = vi.hoisted(() => ({ ensureDaysThrottled: vi.fn(), runQuery: vi.fn() }));
vi.mock('@/data/materialize', async (original) => ({
  ...(await original<typeof import('@/data/materialize')>()),
  ensureDaysThrottled: mocks.ensureDaysThrottled,
}));
vi.mock('@/db/run-query', () => ({ runQuery: mocks.runQuery }));

const { answerQuery, DAYS_TIMEOUT_MS, merchantNames } = await import('./answer-query');

// What reaches the database, and when. The answers themselves are checked against the reference
// engine on a real one, in src/app/api/api.int.test.ts.
const db = { $client: { the: 'pool' } } as unknown as PooledDb;
/** 23:30 on 30 November in Austin; already 1 December in Barranquilla. */
const clock = () => new Date('2026-12-01T05:30:00Z');
const spec: QuerySpec = {
  v: 1,
  filters: { period: { type: 'relative', unit: 'month', offset: 0 } },
  view: { kind: 'list' },
};

describe('answerQuery', () => {
  beforeEach(() => {
    mocks.ensureDaysThrottled.mockResolvedValue(null);
    mocks.runQuery.mockImplementation((_pool: unknown, query: CompiledQuery<unknown>) =>
      Promise.resolve(query.decode([])),
    );
  });
  afterEach(() => {
    vi.clearAllMocks();
  });

  it("reads the date in the dataset's time zone", async () => {
    const us = await answerQuery(db, { datasetId: 'us', spec, locale: 'en' }, clock);
    expect(us.result.days).toMatchObject({ from: '2026-11-01', to: '2026-11-29' });
    const co = await answerQuery(db, { datasetId: 'co', spec, locale: 'en' }, clock);
    expect(co.result.days).toBeNull(); // the month has only just begun
  });

  it('runs the view and the tiles on the pool, after bringing the days up to date', async () => {
    const answer = await answerQuery(db, { datasetId: 'us', spec, locale: 'es', page: 2 }, clock);
    expect(mocks.ensureDaysThrottled).toHaveBeenCalledExactlyOnceWith(db, 'us', clock);
    expect(mocks.runQuery).toHaveBeenCalledTimes(2);
    for (const [pool] of mocks.runQuery.mock.calls) expect(pool).toBe(db.$client);
    expect(mocks.ensureDaysThrottled.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.runQuery.mock.invocationCallOrder[0] ?? 0,
    );
    const view = (mocks.runQuery.mock.calls as [unknown, CompiledQuery][])[0]?.[1];
    expect(answer.sql).toEqual({ text: view?.sql, params: view?.params });
    expect(answer.upToDate).toBe(true);
    expect(answer.result.view).toMatchObject({ kind: 'list', page: 2, rows: [] });
    expect(answer.result.days?.label).toContain('nov');
  });

  it.each([
    [new Error('disk full'), 'disk full'],
    ['odd', 'odd'],
  ])(
    'goes on without the missing days when adding them fails, and logs it',
    async (thrown, text) => {
      const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      mocks.ensureDaysThrottled.mockRejectedValueOnce(thrown);
      const answer = await answerQuery(db, { datasetId: 'us', spec, locale: 'en' }, clock);
      expect(answer.result.view.kind).toBe('list');
      expect(answer.upToDate).toBe(false);
      expect(log).toHaveBeenCalledExactlyOnceWith(
        `Materializing us before a query failed: ${text}`,
      );
      log.mockRestore();
    },
  );

  it('stops waiting for the days when another process holds them up', async () => {
    vi.useFakeTimers();
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      mocks.ensureDaysThrottled.mockReturnValueOnce(new Promise(() => undefined));
      const answer = answerQuery(db, { datasetId: 'us', spec, locale: 'en' }, clock);
      await vi.advanceTimersByTimeAsync(DAYS_TIMEOUT_MS - 1);
      expect(mocks.runQuery).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect((await answer).upToDate).toBe(false);
      expect(log).toHaveBeenCalledExactlyOnceWith(
        'Materializing us before a query failed: no answer in 4000 ms',
      );
    } finally {
      log.mockRestore();
      vi.useRealTimers();
    }
  });

  it('leaves no timer behind when the days are ready', async () => {
    vi.useFakeTimers();
    try {
      await answerQuery(db, { datasetId: 'us', spec, locale: 'en' }, clock);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('fails when a query fails', async () => {
    mocks.runQuery.mockRejectedValueOnce(new Error('no such table'));
    await expect(answerQuery(db, { datasetId: 'us', spec, locale: 'en' }, clock)).rejects.toThrow(
      'no such table',
    );
  });
});

describe('merchantNames', () => {
  const dataset = { merchantName: (id: string) => (id === 'us_heb' ? 'H-E-B' : undefined) };
  const names = (merchants?: NonNullable<QuerySpec['filters']['merchants']>) =>
    merchantNames({ ...spec, filters: merchants ? { merchants } : {} }, dataset);

  it('names what a spec includes and excludes, and gives the id of one without a name', () => {
    expect(names({ include: ['us_heb'] })).toEqual({ us_heb: 'H-E-B' });
    expect(names({ exclude: ['us_heb', 'us_new'] })).toEqual({ us_heb: 'H-E-B', us_new: 'us_new' });
    expect(names()).toEqual({});
  });
});
