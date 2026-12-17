import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ParseOutcome } from '@/ai-contract/types';
import { specCatalog } from '@/data/catalog';
import {
  closeBudgetDays,
  exhaustedBudget,
  reserveBudget,
  settleBudget,
  type Reservation,
} from '@/db/ai-budget';
import { createDb, type PooledDb } from '@/db/client';
import { runMigrations } from '@/db/migrate';
import { countRequest } from '@/db/rate-limits';
import { applyRetention } from '@/db/retention';
import { aiBudget, aiCache, aiRequests, rateLimits } from '@/db/schema';
import { seedCatalog } from '@/db/seed';

import { createAppDatabase, startPostgres, type TestDatabase } from '../../test/helpers/postgres';

import { cachedOutcome, cacheOutcome } from './ai-cache';
import { logAiRequest } from './ai-log';
import { checkRateLimit, FREE_ROWS, mayKeepRow } from './rate-limit';

/** The guards of the AI routes on a real Postgres, where what matters is many requests at once. */

const NOW = new Date('2026-12-17T12:30:00Z');
const CAPS = { dayUsd: 0.5, monthUsd: 5 };
const PARALLEL = 20;

let container: TestDatabase | undefined;
let db: PooledDb;

beforeAll(async () => {
  container = await startPostgres();
  const url = await createAppDatabase(container, 'lupa_guards');
  await runMigrations(url);
  // A connection for each request, or they would wait their turn in the pool and prove nothing.
  ({ db } = createDb(url, { max: PARALLEL }));
  await seedCatalog(db);
}, 120_000);

afterAll(async () => {
  await db.$client.end();
  await container?.stop();
});

beforeEach(async () => {
  for (const table of [aiBudget, aiCache, aiRequests, rateLimits]) await db.delete(table);
});

const atOnce = <T>(run: (i: number) => Promise<T>) =>
  Promise.all(Array.from({ length: PARALLEL }, (_, i) => run(i)));

describe('the budget', () => {
  const ledger = async () => {
    const rows = await db.select().from(aiBudget).orderBy(aiBudget.period);
    return Object.fromEntries(
      rows.map((row) => [
        row.period,
        [Number(row.reservedUsd), Number(row.spentUsd), Number(row.capUsd)],
      ]),
    );
  };
  const reserve = async (usd: number, caps = CAPS, now = NOW): Promise<Reservation> => {
    const reserved = await reserveBudget(db, usd, caps, now);
    if (!reserved.ok) throw new Error(`no room in the ${reserved.exhausted}`);
    return reserved.reservation;
  };

  it('sets money aside in the day and the month, then counts what it really cost', async () => {
    const reservation = await reserve(0.03);
    expect(reservation).toEqual({ day: '2026-12-17', month: '2026-12', usd: 0.03 });
    expect(await ledger()).toEqual({ '2026-12': [0.03, 0, 5], '2026-12-17': [0.03, 0, 0.5] });
    await settleBudget(db, reservation, 0.012345);
    expect(await ledger()).toEqual({
      '2026-12': [0, 0.012345, 5],
      '2026-12-17': [0, 0.012345, 0.5],
    });
  });

  it.each([
    ['day', CAPS, 16],
    ['month', { dayUsd: 0.5, monthUsd: 0.1 }, 3],
  ] as const)(
    'never lets 20 requests at once pass the cap of the %s',
    async (period, caps, fit) => {
      const answers = await atOnce(() => reserveBudget(db, 0.03, caps, NOW));
      const refused = answers.filter((answer) => !answer.ok);
      expect(refused).toHaveLength(PARALLEL - fit);
      expect(refused.every((answer) => answer.exhausted === period)).toBe(true);
      const reserved = Number((fit * 0.03).toFixed(2));
      expect(await ledger()).toMatchObject({
        '2026-12': [reserved, 0, caps.monthUsd],
        '2026-12-17': [reserved, 0, caps.dayUsd],
      });
    },
  );

  it('keeps count while 20 visitors reserve and settle until nothing is left', async () => {
    const spent = await atOnce(async (i) => {
      const cost = 0.01 + i / 1000; // from 0.010 to 0.029, always less than was reserved
      for (let calls = 0; ; calls++) {
        const reserved = await reserveBudget(db, 0.03, CAPS, NOW);
        if (!reserved.ok) return calls * cost;
        await settleBudget(db, reserved.reservation, cost);
      }
    });
    const total = Number(spent.reduce((sum, usd) => sum + usd, 0).toFixed(6));
    expect(total).toBeGreaterThan(0.3);
    expect(total).toBeLessThanOrEqual(0.5);
    expect(await ledger()).toEqual({
      '2026-12': [0, total, 5],
      '2026-12-17': [0, total, 0.5],
    });
  });

  it('fills a cap to the last cent', async () => {
    await reserve(0.1, { dayUsd: 0.3, monthUsd: 5 });
    await reserve(0.2, { dayUsd: 0.3, monthUsd: 5 }); // 0.1 + 0.2 > 0.3 in floating point
    const more = await reserveBudget(db, 0.000001, { dayUsd: 0.3, monthUsd: 5 }, NOW);
    expect(more).toEqual({ ok: false, exhausted: 'day' });
  });

  it('counts what a call cost beyond its reservation, and leaves less for the next', async () => {
    await settleBudget(db, await reserve(0.03), 0.48);
    expect(await reserveBudget(db, 0.03, CAPS, NOW)).toEqual({ ok: false, exhausted: 'day' });
    await reserve(0.02);
  });

  it('settles in the day and month of the reservation, though midnight has passed', async () => {
    const lastMoment = new Date('2026-12-31T23:59:59.900Z');
    const reservation = await reserve(0.03, CAPS, lastMoment);
    await reserve(0.02, CAPS, new Date('2027-01-01T00:00:00Z'));
    await settleBudget(db, reservation, 0.01);
    expect(await ledger()).toEqual({
      '2026-12': [0, 0.01, 5],
      '2026-12-31': [0, 0.01, 0.5],
      '2027-01': [0.02, 0, 5],
      '2027-01-01': [0.02, 0, 0.5],
    });
  });

  it('follows a cap that changes halfway through the month', async () => {
    await reserve(0.4);
    const lower = { dayUsd: 0.25, monthUsd: 5 };
    expect(await reserveBudget(db, 0.03, lower, NOW)).toEqual({ ok: false, exhausted: 'day' });
    await reserve(0.4, { dayUsd: 1, monthUsd: 6 });
    expect(await ledger()).toEqual({ '2026-12': [0.8, 0, 6], '2026-12-17': [0.8, 0, 1] });
  });

  it('says what is exhausted without reserving', async () => {
    const left = (caps = CAPS) => exhaustedBudget(db, 0.03, caps, NOW);
    expect(await left()).toBeNull();
    expect(await ledger()).toEqual({});
    await reserve(0.48);
    expect(await left()).toBe('day');
    expect(await left({ dayUsd: 1, monthUsd: 0.5 })).toBe('month');
    expect(await left({ dayUsd: 0.5, monthUsd: 0.5 })).toBe('month');
    expect(await left({ dayUsd: 0.51, monthUsd: 0.51 })).toBeNull();
  });

  it('counts reservations that nobody settled as spent once their day is over', async () => {
    await reserve(0.03, CAPS, new Date('2026-12-16T10:00:00Z'));
    await settleBudget(db, await reserve(0.03, CAPS, new Date('2026-12-16T11:00:00Z')), 0.01);
    await reserve(0.02); // today's: the request may still be running
    expect(await closeBudgetDays(db, NOW)).toEqual({ closed: 1 });
    const after = {
      '2026-12': [0.02, 0.04, 5],
      '2026-12-16': [0, 0.04, 0.5],
      '2026-12-17': [0.02, 0, 0.5],
    };
    expect(await ledger()).toEqual(after);
    expect(await closeBudgetDays(db, NOW)).toEqual({ closed: 0 });
    expect(await ledger()).toEqual(after);
  });

  it('closes a day once when the cron runs twice at the same time', async () => {
    await reserve(0.03, CAPS, new Date('2026-12-16T10:00:00Z'));
    // Holds the day until both runs have seen it open and wait for it.
    const holder = await db.$client.connect();
    let runs: Promise<{ closed: number }[]>;
    try {
      await holder.query("begin; select from ai_budget where period = '2026-12-16' for update");
      runs = Promise.all([closeBudgetDays(db, NOW), closeBudgetDays(db, NOW)]);
      await vi.waitFor(
        async () => {
          // Not on the holder: inside a transaction this view never changes.
          const { rows } = await db.$client.query<{ n: number }>(
            `select count(*)::int as n from pg_stat_activity
             where datname = current_database() and wait_event_type = 'Lock'`,
          );
          expect(rows[0]?.n).toBe(2);
        },
        { timeout: 10_000 },
      );
    } finally {
      await holder.query('commit');
      holder.release();
    }
    expect((await runs).map(({ closed }) => closed).sort()).toEqual([0, 1]);
    expect(await ledger()).toEqual({ '2026-12': [0, 0.03, 5], '2026-12-16': [0, 0.03, 0.5] });
  });
});

describe('the limits', () => {
  const counts = async () => {
    const rows = await db.select().from(rateLimits);
    return Object.fromEntries(rows.map(({ key, bucket, count }) => [`${key} ${bucket}`, count]));
  };

  it('let 10 of 20 questions at once through, and count only those', async () => {
    const answers = await atOnce(() => checkRateLimit(db, 'ask', 'abc', NOW));
    expect(answers.filter((answer) => answer === null)).toHaveLength(10);
    expect(answers.find((answer) => answer !== null)).toMatchObject({
      scope: 'visitor',
      retryAfterSeconds: 1800,
    });
    expect(await counts()).toEqual({
      'ask:abc h:2026121712': 10,
      'ask:abc d:20261217': 10,
      'ask:everyone d:20261217': 10,
    });
  });

  it('start again with the hour, until the day is full', async () => {
    const asked: (string | undefined)[] = [];
    for (let hour = 12; hour < 16; hour++) {
      const at = new Date(Date.UTC(2026, 11, 17, hour, 30));
      for (let i = 0; i < 10; i++) {
        asked.push((await checkRateLimit(db, 'ask', 'abc', at))?.resetsAt.toISOString());
      }
    }
    expect(asked.slice(0, 30)).toEqual(Array(30).fill(undefined));
    expect(asked.slice(30)).toEqual(Array(10).fill('2026-12-18T00:00:00.000Z'));
    // Another visitor, and the same one's explanations, have their own.
    expect(await checkRateLimit(db, 'ask', 'def', NOW)).toBeNull();
    expect(await checkRateLimit(db, 'explain', 'abc', NOW)).toBeNull();
  });

  it("stop everyone's questions at 400 a day, but not their explanations", async () => {
    const everyone = { key: 'ask:everyone', bucket: 'd:20261217' };
    await db.insert(rateLimits).values({ ...everyone, count: 395 });
    const answers = await atOnce((i) => checkRateLimit(db, 'ask', `visitor-${String(i)}`, NOW));
    expect(answers.filter((answer) => answer === null)).toHaveLength(5);
    expect(answers.find((answer) => answer !== null)).toMatchObject({
      scope: 'everyone',
      retryAfterSeconds: 11.5 * 3600,
    });
    expect((await counts())['ask:everyone d:20261217']).toBe(400);
    // Those who were refused still have all their questions.
    expect(Object.values(await counts()).reduce((sum, n) => sum + n)).toBe(400 + 2 * 5);
    expect(await checkRateLimit(db, 'explain', 'abc', NOW)).toBeNull();
  });

  it('name each counter that is full', async () => {
    const counters = ['a', 'b', 'c'].map((key) => ({ key, bucket: 'd:20261217', limit: 1 }));
    expect(await countRequest(db, counters.slice(0, 2))).toEqual([]);
    expect(await countRequest(db, counters)).toEqual(counters.slice(0, 2));
    expect(await counts()).toEqual({ 'a d:20261217': 1, 'b d:20261217': 1 });
  });

  it('leave room for only so many rows of free answers a day, whoever asks', async () => {
    const from = (ip: string) =>
      new Request('https://lupa.example', { headers: { 'x-forwarded-for': ip } });
    const everyone = { key: 'row:everyone', bucket: 'd:20261217' };
    await db.insert(rateLimits).values({ ...everyone, count: FREE_ROWS.day - 5 });
    const kept = await atOnce((i) => mayKeepRow(db, from(`192.0.2.${String(i)}`), NOW));
    expect(kept.filter(Boolean)).toHaveLength(5);
    expect((await counts())['row:everyone d:20261217']).toBe(FREE_ROWS.day);
    // The rest left no counter behind either, and questions are counted apart.
    expect(await db.$count(rateLimits)).toBe(1 + 5);
    expect(await checkRateLimit(db, 'ask', 'abc', NOW)).toBeNull();
  });

  it('use buckets that retention deletes after two days', async () => {
    await checkRateLimit(db, 'ask', 'abc', NOW);
    await applyRetention(db, new Date('2026-12-19T23:00:00Z'));
    expect(Object.keys(await counts())).toHaveLength(3);
    await applyRetention(db, new Date('2026-12-20T00:00:00Z'));
    expect(await counts()).toEqual({});
  });
});

describe('the cache', () => {
  const outcome = (metric: 'sum' | 'count'): ParseOutcome => ({
    result: { kind: 'query', spec: { v: 1, filters: {}, view: { kind: 'total', metric } } },
    trace: { calls: [], toolCalls: [], repairs: 0 },
  });
  const after = (ms: number) => new Date(NOW.getTime() + ms);
  const DAY_MS = 86_400_000;
  const read = (now: Date, key = 'a-key') => cachedOutcome(db, key, specCatalog('us'), now);

  it('keeps an outcome for 24 hours', async () => {
    expect(await read(NOW)).toBeNull();
    await cacheOutcome(db, 'a-key', outcome('sum'), NOW);
    expect(await read(after(0))).toEqual(outcome('sum'));
    expect(await read(after(DAY_MS - 1))).toEqual(outcome('sum'));
    expect(await read(after(DAY_MS))).toBeNull();
    expect(await read(NOW, 'another-key')).toBeNull();
  });

  it('replaces an outcome, and starts its day again', async () => {
    await cacheOutcome(db, 'a-key', outcome('sum'), NOW);
    await atOnce(() => cacheOutcome(db, 'a-key', outcome('count'), after(1000)));
    expect(await read(after(DAY_MS))).toEqual(outcome('count'));
    expect(await db.$count(aiCache)).toBe(1);
  });
});

describe('the log', () => {
  beforeEach(() => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('keeps what a live answer used and cost', async () => {
    const call = {
      model: 'claude-sonnet-5-5',
      inputTokens: 1201,
      outputTokens: 80,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      latencyMs: 800,
      stopReason: 'end_turn',
    };
    await logAiRequest(db, {
      requestId: 'req-1',
      route: 'ask',
      source: 'live',
      datasetId: 'co',
      locale: 'es',
      question: '¿Cuánto gasté en café?',
      result: { kind: 'query' },
      model: 'claude-sonnet-5-5',
      aiVersion: '1',
      trace: { calls: [call], toolCalls: [], repairs: 0 },
      latencyMs: 912.4,
      ipHash: 'abc',
    });
    const [row] = await db.select().from(aiRequests).where(eq(aiRequests.datasetId, 'co'));
    expect(row).toMatchObject({
      route: 'ask',
      source: 'live',
      locale: 'es',
      question: '¿Cuánto gasté en café?',
      specHash: null,
      resultKind: 'query',
      errorCode: null,
      inputTokens: 1201,
      outputTokens: 80,
      costUsd: '0.003202',
      latencyMs: 912,
      ipHash: 'abc',
    });
    expect(Date.now() - (row?.createdAt.getTime() ?? 0)).toBeLessThan(60_000);
  });
});
