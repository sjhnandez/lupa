import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { exhaustedBudget } from '@/db/ai-budget';
import { createDb, type PooledDb } from '@/db/client';
import { runMigrations } from '@/db/migrate';
import { applyRetention } from '@/db/retention';
import { aiBudget, aiRequests } from '@/db/schema';
import { seedCatalog } from '@/db/seed';

import { createAppDatabase, startPostgres, type TestDatabase } from '../../test/helpers/postgres';
import { seedUsage } from '../../test/helpers/seed-usage';
import { exampleUsage, USAGE_TODAY } from '../../test/helpers/usage';

import { RESERVE_USD } from './ai-config';
import { countUsage } from './usage';
import type { Usage } from './usage-types';

/** What /stats counts, on a real Postgres: which day a request is on, which ones count, and the percentiles. */

const NOW = new Date(`${USAGE_TODAY}T15:00:00Z`);
const CAPS = { dayUsd: 0.5, monthUsd: 5 };

let container: TestDatabase | undefined;
let db: PooledDb;
let url: string;

beforeAll(async () => {
  container = await startPostgres();
  url = await createAppDatabase(container, 'lupa_usage');
  await runMigrations(url);
  ({ db } = createDb(url, { max: 2 }));
  await seedCatalog(db);
}, 120_000);

afterAll(async () => {
  await db.$client.end();
  await container?.stop();
});

beforeEach(async () => {
  await db.delete(aiRequests);
  await db.delete(aiBudget);
});

type Row = typeof aiRequests.$inferInsert;
const asked = (at: string, about: Partial<Row> = {}): Row => ({
  createdAt: new Date(at),
  route: 'ask',
  source: 'live',
  datasetId: 'us',
  locale: 'en',
  resultKind: 'query',
  latencyMs: 1000,
  ...about,
});
const save = (...rows: Row[]) => db.insert(aiRequests).values(rows);
const usage = () => countUsage(db, NOW, CAPS);
const on = (counted: Usage, day: string) => counted.days.find((each) => each.day === day);

it('has nothing but zeros before the first question', async () => {
  const counted = await usage();
  expect(counted).toMatchObject({
    asOf: '2026-11-18T15:00:00.000Z',
    questions: { total: 0, unanswered: 0, live: 0, cache: 0, recorded: 0 },
    latency: null,
    budget: { month: '2026-11', usedUsd: 0, capUsd: 5, state: 'available' },
    results: [],
  });
  expect(counted.days).toHaveLength(30);
  expect(counted.days[0]).toEqual({
    day: '2026-10-20',
    live: 0,
    cache: 0,
    recorded: 0,
    latency: null,
  });
  expect(counted.days.at(-1)?.day).toBe('2026-11-18');
});

describe('the days', () => {
  it('are UTC days, whatever the time zone of the connection', async () => {
    const elsewhere = createDb(`${url}?options=-c%20TimeZone%3DAsia/Tokyo`, { max: 1 });
    try {
      await save(asked('2026-11-17T23:59:59.999Z'), asked('2026-11-18T00:00:00Z'));
      for (const each of [db, elsewhere.db]) {
        const counted = await countUsage(each, NOW, CAPS);
        expect(on(counted, '2026-11-17')?.live).toBe(1);
        expect(on(counted, '2026-11-18')?.live).toBe(1);
      }
    } finally {
      await elsewhere.pool.end();
    }
  });

  it('are 30, and leave out what is before or after them everywhere', async () => {
    await save(
      asked('2026-10-19T23:59:59.999Z', {
        latencyMs: 9000,
        errorCode: 'ai_busy',
        resultKind: null,
      }),
      asked('2026-10-20T00:00:00Z'),
      asked('2026-11-18T23:59:59.999Z'),
      asked('2026-11-19T00:00:00Z', { latencyMs: 9000, errorCode: 'ai_busy', resultKind: null }),
    );
    const counted = await usage();
    expect(counted.questions.total).toBe(2);
    expect(counted.latency).toEqual({ answers: 2, p50: 1000, p95: 1000 });
    expect(counted.results).toEqual([{ code: 'query', questions: 2, explanations: 0 }]);
  });

  it('are all kept by the retention, also just before the cron runs', async () => {
    await save(asked('2026-10-20T00:00:00Z'));
    await applyRetention(db, new Date('2026-11-18T23:59:59Z'));
    expect((await usage()).questions.total).toBe(1);
  });
});

it('counts questions by where the answer came from, and explanations only in the table', async () => {
  await save(
    asked('2026-11-18T01:00:00Z'),
    asked('2026-11-18T02:00:00Z', { source: 'cache', latencyMs: 10 }),
    asked('2026-11-18T03:00:00Z', { source: 'recorded', latencyMs: 5 }),
    asked('2026-11-18T04:00:00Z', { source: 'recorded', latencyMs: 5, resultKind: 'unsupported' }),
    asked('2026-11-18T05:00:00Z', { route: 'explain', resultKind: 'verified', latencyMs: 7000 }),
    asked('2026-11-18T06:00:00Z', { route: 'explain', resultKind: null, errorCode: 'ai_busy' }),
    asked('2026-11-18T07:00:00Z', { resultKind: null, errorCode: 'ai_busy' }),
  );
  const counted = await usage();
  expect(counted.questions).toEqual({ total: 5, unanswered: 1, live: 1, cache: 1, recorded: 2 });
  expect(on(counted, '2026-11-18')).toMatchObject({ live: 1, cache: 1, recorded: 2 });
  expect(counted.results).toEqual([
    { code: 'query', questions: 3, explanations: 0 },
    { code: 'unsupported', questions: 1, explanations: 0 },
    { code: 'verified', questions: 0, explanations: 1 },
    { code: 'ai_busy', questions: 1, explanations: 1 },
  ]);
});

it("doesn't call it an answer when a question failed, was refused or was given up on", async () => {
  await save(
    asked('2026-11-18T01:00:00Z', { resultKind: null, errorCode: 'budget_exhausted' }),
    asked('2026-11-18T02:00:00Z', { resultKind: null, errorCode: 'ai_timeout' }),
    asked('2026-11-18T03:00:00Z', { resultKind: 'aborted' }),
    asked('2026-11-18T04:00:00Z', { resultKind: 'clarify' }),
  );
  const counted = await usage();
  expect(counted.questions).toEqual({ total: 4, unanswered: 3, live: 1, cache: 0, recorded: 0 });
  expect(on(counted, '2026-11-18')?.live).toBe(1);
  expect(counted.results.map(({ code }) => code)).toEqual([
    'clarify',
    'aborted',
    'ai_timeout',
    'budget_exhausted',
  ]);
});

it('shows a code that this version does not know, after the others', async () => {
  await save(
    asked('2026-11-18T01:00:00Z', { resultKind: 'an_old_kind' }),
    asked('2026-11-18T02:00:00Z'),
  );
  expect((await usage()).results.map(({ code }) => code)).toEqual(['query', 'an_old_kind']);
});

describe('the latency', () => {
  it('is of new answers only: no explanations, free answers, failures or visitors who left', async () => {
    await save(
      ...[1000, 2000, 3000, 4000, 5000].map((latencyMs) =>
        asked('2026-11-17T01:00:00Z', { latencyMs }),
      ),
      asked('2026-11-18T01:00:00Z', { latencyMs: 9000, resultKind: 'clarify' }),
      asked('2026-11-18T01:00:00Z', { latencyMs: 1, source: 'cache' }),
      asked('2026-11-18T01:00:00Z', { latencyMs: 1, source: 'recorded' }),
      asked('2026-11-18T01:00:00Z', { latencyMs: 1, resultKind: 'aborted' }),
      asked('2026-11-18T01:00:00Z', { latencyMs: 1, resultKind: null, errorCode: 'ai_timeout' }),
      asked('2026-11-18T01:00:00Z', { latencyMs: 1, route: 'explain', resultKind: 'verified' }),
    );
    const counted = await usage();
    // Between two values, a percentile is in proportion: 95% of the way from 1 s to 5 s.
    expect(on(counted, '2026-11-17')?.latency).toEqual({ answers: 5, p50: 3000, p95: 4800 });
    expect(on(counted, '2026-11-18')?.latency).toEqual({ answers: 1, p50: 9000, p95: 9000 });
    expect(counted.latency).toEqual({ answers: 6, p50: 3500, p95: 8000 });
  });

  it('is null on a day when every question failed', async () => {
    await save(asked('2026-11-18T01:00:00Z', { resultKind: null, errorCode: 'ai_timeout' }));
    const counted = await usage();
    expect(on(counted, '2026-11-18')).toMatchObject({ live: 0, latency: null });
    expect(counted.latency).toBeNull();
  });
});

describe('the budget', () => {
  const spend = (spentUsd: string, reservedUsd = '0', period = '2026-11') =>
    db.insert(aiBudget).values({ period, capUsd: '4', spentUsd, reservedUsd });

  it("is this month's, with what is set aside, against the cap that holds now", async () => {
    await spend('1.2', '0.05');
    await spend('0.4', '0', '2026-11-18');
    await spend('3', '0', '2026-10');
    const { budget } = await usage();
    expect(budget.usedUsd).toBeCloseTo(1.25, 6);
    expect(budget).toMatchObject({ month: '2026-11', capUsd: 5, state: 'available' });
  });

  it.each([
    ['3.749999', 'available'],
    ['3.75', 'low'],
    // The next question sets USD 0.03 aside: it still fits here, and one millionth later it doesn't.
    ['4.97', 'low'],
    ['4.970001', 'month_exhausted'],
    ['5.2', 'month_exhausted'],
  ])('with USD %s of 5 used is %s', async (spent, state) => {
    await spend(spent);
    expect((await usage()).budget.state).toBe(state);
  });

  // The guard refuses the next question when either has no room, and the meter must say so (src/db/ai-budget.ts).
  it.each([
    ['1.2', '0.47', 'available'],
    ['1.2', '0.470001', 'day_exhausted'],
    ['4', '0.5', 'day_exhausted'],
    ['4.98', '0.5', 'month_exhausted'],
  ])('with USD %s used in the month and %s today is %s', async (month, day, state) => {
    await spend(month);
    await spend(day, '0', '2026-11-18');
    await spend('0.5', '0', '2026-11-17');
    expect((await usage()).budget.state).toBe(state);
    const refused = await exhaustedBudget(db, RESERVE_USD.ask, CAPS, NOW);
    expect(refused === null ? 'available' : `${refused}_exhausted`).toBe(state);
  });
});

it('reads the made-up usage back as the stories have it', async () => {
  await seedUsage(db);
  const counted = await usage();
  expect(counted.questions).toEqual(exampleUsage.questions);
  expect(counted.days.map(({ live, cache, recorded }) => [live, cache, recorded])).toEqual(
    exampleUsage.days.map(({ live, cache, recorded }) => [live, cache, recorded]),
  );
  expect(counted.days.map(({ latency }) => latency?.answers)).toEqual(
    exampleUsage.days.map(({ latency }) => latency?.answers),
  );
  expect(counted.budget).toEqual(exampleUsage.budget);
});

it('/api/stats answers with it, for the CDN to keep as long as it still counts as new', async () => {
  await seedUsage(db);
  vi.stubEnv('VERCEL', undefined);
  vi.stubEnv('DATABASE_URL', url);
  vi.stubEnv('LUPA_TODAY', USAGE_TODAY);
  vi.stubEnv('LUPA_ALLOW_TODAY_OVERRIDE', '1');
  vi.stubEnv('AI_BUDGET_MONTHLY_USD', undefined);
  const { GET } = await import('@/app/api/stats/route');
  const { sharedDb } = await import('@/db/client');
  try {
    const response = await GET();
    expect(response.status).toBe(200);
    const [, seconds] =
      /^public, max-age=0, s-maxage=(\d+)$/.exec(response.headers.get('cache-control') ?? '') ?? [];
    expect(Number(seconds)).toBeGreaterThan(290);
    expect(Number(seconds)).toBeLessThanOrEqual(300);
    const body = (await response.json()) as Usage;
    expect(body).toMatchObject({ questions: exampleUsage.questions, budget: exampleUsage.budget });

    // No second count within five minutes.
    await db.delete(aiRequests);
    expect(await (await GET()).json()).toEqual(body);
  } finally {
    await sharedDb().$client.end();
    vi.unstubAllEnvs();
  }
});
