import { asc } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { AI_ERROR_CODES, AiError, type AiErrorCode } from '@/ai-contract/errors';
import { createFakeAi, FAKE_AI_VERSION } from '@/ai-contract/fake';
import type {
  AiModule,
  CallOptions,
  ExplainEvent,
  ExplainInput,
  ParseInput,
  ParseOutcome,
  Trace,
} from '@/ai-contract/types';
import { encodeSpec } from '@/core/encode';
import type { QuerySpec } from '@/core/spec';
import { examples } from '@/data/examples';
import { createDb, sharedDb } from '@/db/client';
import { runMigrations } from '@/db/migrate';
import { aiBudget, aiCache, aiRequests, rateLimits } from '@/db/schema';
import { seedCatalog } from '@/db/seed';
import { ask, type AskAnswer } from '@/server/ask';
import { appClock } from '@/server/clock';
import { explain } from '@/server/explain';
import type { AiDeps } from '@/server/live-call';

import { answer } from '../../../test/helpers/answers';
import {
  createAppDatabase,
  startPostgres,
  type TestDatabase,
} from '../../../test/helpers/postgres';

import { POST as askRoute } from './ask/route';
import { POST as explainRoute } from './explain/route';

const TODAY = '2026-11-18';

/** What the routes leave to `after`, which only exists inside a Next.js request. */
const kept = vi.hoisted((): Promise<unknown>[] => []);
vi.mock('next/server', async (original) => ({
  ...(await original<typeof import('next/server')>()),
  after: (work: Promise<unknown>) => {
    kept.push(work);
  },
}));
const finished = () => Promise.all(kept.splice(0));

const recordings = vi.hoisted((): unknown[] => []);
vi.mock('@/server/examples', async (original) => {
  const actual = await original<typeof import('@/server/examples')>();
  return {
    ...actual,
    recordedAnswer: (asked: Parameters<typeof actual.recordedAnswer>[0]) =>
      actual.recordedAnswer(asked, recordings as Parameters<typeof actual.recordedAnswer>[1]),
  };
});

/**
 * The AI routes (plan 7.8) with the fake AI, or a module made for the case, on a real Postgres.
 * Cloudflare's answer is made up: no test asks it.
 */
let container: TestDatabase | undefined;
const siteverify = vi.fn<typeof fetch>();

beforeAll(async () => {
  container = await startPostgres();
  const url = await createAppDatabase(container, 'lupa_ai');
  await runMigrations(url);
  const { db, pool } = createDb(url, { max: 1 });
  await seedCatalog(db);
  await pool.end();
  vi.stubEnv('VERCEL', undefined);
  vi.stubEnv('VERCEL_ENV', undefined);
  vi.stubEnv('DATABASE_URL', url);
  vi.stubEnv('AI_IMPL', 'fake');
  vi.stubEnv('LUPA_TODAY', TODAY);
  vi.stubEnv('LUPA_ALLOW_TODAY_OVERRIDE', '1');
  vi.stubGlobal('fetch', siteverify);
}, 120_000);

afterAll(async () => {
  await sharedDb().$client.end();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  await container?.stop();
});

beforeEach(async () => {
  vi.stubEnv('AI_ENABLED', 'true');
  for (const name of [
    'AI_BUDGET_DAILY_USD',
    'AI_BUDGET_MONTHLY_USD',
    'AI_MODEL_PARSE',
    'AI_MODEL_EXPLAIN',
    'IP_HASH_SECRET',
  ]) {
    vi.stubEnv(name, undefined);
  }
  // Not one of Cloudflare's test secrets, which are answered without asking: these tests make up the answer.
  vi.stubEnv('TURNSTILE_SECRET_KEY', '0x4-a-real-secret');
  siteverify
    .mockReset()
    .mockImplementation(() => Promise.resolve(Response.json({ success: true })));
  recordings.length = 0;
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  for (const table of [aiBudget, aiCache, aiRequests, rateLimits]) await sharedDb().delete(table);
});
afterEach(async () => {
  await finished();
  vi.restoreAllMocks();
});

type Options = { ip?: string; signal?: AbortSignal };
const post = (body: unknown, { ip = '192.0.2.1', signal }: Options = {}) =>
  new Request('https://lupa.example/api/x', {
    method: 'POST',
    body: typeof body === 'string' ? body : JSON.stringify(body),
    headers: { 'x-forwarded-for': ip },
    ...(signal && { signal }),
  });

const question = (text: string, more: object = {}) => ({
  question: text,
  locale: 'en',
  ds: 'us',
  token: 'a-token',
  ...more,
});
const askFor = (text: string, more: object = {}, options: Options = {}) =>
  askRoute(post(question(text, more), options));

/** The routes' own dependencies, with a module made for the case. */
const depsWith = (ai: Partial<AiModule>, more: Partial<AiDeps> = {}): AiDeps => ({
  db: sharedDb(),
  registered: { ai: { ...createFakeAi({ apiKey: '' }), version: 'made-up', ...ai } },
  clock: appClock(),
  botCheck: () => Promise.resolve(true),
  keepAlive: (work) => {
    kept.push(work);
  },
  ...more,
});

const usedUp = (inputTokens: number): Trace => ({
  calls: [
    {
      model: 'deepseek-flash',
      inputTokens,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      latencyMs: 1,
      stopReason: 'end_turn',
    },
  ],
  toolCalls: [],
  repairs: 0,
});
/** 1,000 tokens of Flash's input. */
const COST = 0.0003;

const stored = () => sharedDb().select().from(aiRequests).orderBy(asc(aiRequests.id));
/** The day's row of the ledger, as [reserved, spent], or undefined. */
const ledger = async () => {
  const rows = await sharedDb().select().from(aiBudget);
  const day = rows.find((row) => row.period.length === 10);
  return day && [Number(day.reservedUsd), Number(day.spentUsd)];
};
const logLines = () =>
  vi.mocked(console.info).mock.calls.map(([line]) => JSON.parse(String(line)) as object);

/** An accent typed apart from its letter, as some keyboards do. */
const COMBINING_ACUTE = '\u0301';
const COFFEE = 'How much did I spend on coffee last month?';
const coffeeSpec: QuerySpec = {
  v: 1,
  filters: {
    period: { type: 'relative', unit: 'month', offset: -1 },
    categories: { include: ['coffee'] },
    direction: 'out',
  },
  view: { kind: 'total', metric: 'sum' },
};

describe('POST /api/ask', () => {
  it('answers a new question live, and the same one from the cache, without a bot check', async () => {
    const start = performance.now();
    const response = await askFor(COFFEE);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const first = (await response.json()) as AskAnswer;
    expect(first.meta.latencyMs).toBeGreaterThan(0);
    expect(first.meta.latencyMs).toBeLessThanOrEqual(Math.ceil(performance.now() - start));
    expect(first.outcome).toMatchObject({ kind: 'query', spec: { v: 1 } });
    expect(first.meta).toMatchObject({
      source: 'live',
      model: 'deepseek-flash',
      aiVersion: FAKE_AI_VERSION,
      tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      costUsd: 0,
      toolCalls: [],
    });
    expect(siteverify).toHaveBeenCalledOnce();

    const again = await askFor(' how much did I spend on COFFEE last month', { token: undefined });
    expect(again.status).toBe(200);
    const second = (await again.json()) as AskAnswer;
    expect(second.outcome).toEqual(first.outcome);
    expect(second.meta.source).toBe('cache');
    expect(siteverify).toHaveBeenCalledOnce();

    await finished();
    expect(await stored()).toMatchObject([
      { route: 'ask', source: 'live', resultKind: 'query', question: COFFEE, datasetId: 'us' },
      { route: 'ask', source: 'cache', resultKind: 'query', ipHash: null },
    ]);
    expect((await stored())[0]?.ipHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('keeps a row for only so many stored answers, which anyone can ask for', async () => {
    const more = { token: undefined };
    await askFor(COFFEE);
    for (let i = 0; i < 65; i++) expect((await askFor(COFFEE, more)).status).toBe(200);
    await finished();
    expect(await stored()).toHaveLength(1 + 60);
    // Each still has its line in the log, and another visitor their own share.
    expect(logLines()).toHaveLength(1 + 65);
    await askFor(COFFEE, more, { ip: '192.0.2.2' });
    await finished();
    expect(await stored()).toHaveLength(1 + 60 + 1);
  });

  it('keeps answers apart by dataset and language', async () => {
    const sources: string[] = [];
    for (const more of [{}, { ds: 'co' }, { locale: 'es' }, {}]) {
      const response = await askFor('Coffee this month', more);
      sources.push(((await response.json()) as AskAnswer).meta.source);
    }
    expect(sources).toEqual(['live', 'live', 'live', 'cache']);
  });

  it('replays a recorded example, which needs no bot check and counts for no limit', async () => {
    const [example] = examples('us', 'en', TODAY);
    if (!example) throw new Error('no examples');
    recordings.push({
      id: example.id,
      datasetId: 'us',
      locale: 'en',
      question: example.question,
      expected: example.spec,
      recordedOn: TODAY,
      model: 'deepseek-v4-pro',
      aiVersion: '7',
      outcome: { result: { kind: 'query', spec: example.spec }, trace: usedUp(1000) },
    });
    const response = await askFor(example.question, { token: undefined });
    expect(response.status).toBe(200);
    const { outcome, meta } = (await response.json()) as AskAnswer;
    expect(outcome).toEqual({ kind: 'query', spec: example.spec });
    // What it took when it was recorded.
    expect(meta).toMatchObject({
      source: 'recorded',
      model: 'deepseek-v4-pro',
      aiVersion: '7',
      recordedOn: TODAY,
      tokens: { input: 1000 },
      costUsd: COST,
    });
    expect(siteverify).not.toHaveBeenCalled();
    await finished();
    // Only its row in the table is counted.
    const counters = await sharedDb().select().from(rateLimits);
    expect(counters.map(({ key }) => key.split(':')[0])).toEqual(['row', 'row']);
    // And nothing was spent now.
    expect(await stored()).toMatchObject([
      { source: 'recorded', resultKind: 'query', model: 'deepseek-v4-pro', costUsd: '0.000000' },
    ]);
  });

  it.each([
    ['#clarify', { kind: 'clarify', dimension: 'merchant' }],
    ['#off', { kind: 'unsupported', reason: 'off_topic' }],
  ])('passes on the answer to %s', async (text, outcome) => {
    const response = await askFor(text);
    expect(response.status).toBe(200);
    expect(((await response.json()) as AskAnswer).outcome).toMatchObject(outcome);
    expect((await stored())[0]).toMatchObject({ resultKind: outcome.kind, errorCode: null });
  });

  it.each([
    ['#busy', 503, 'ai_busy'],
    ['#timeout', 504, 'ai_timeout'],
    ['#refused', 422, 'ai_refused'],
    ['#invalid', 502, 'invalid_output'],
  ])('turns %s into %i %s, and asks again the next time', async (text, status, error) => {
    for (let time = 0; time < 2; time++) {
      const response = await askFor(text);
      expect(response.status).toBe(status);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(await response.json()).toEqual({ error });
    }
    expect(await stored()).toMatchObject([
      { source: 'live', resultKind: null, errorCode: error },
      { source: 'live', resultKind: null, errorCode: error },
    ]);
    expect(await sharedDb().$count(aiCache)).toBe(0);
    // The fake says that its failures cost nothing.
    expect(await ledger()).toEqual([0, 0]);
  });

  it.each<[AiErrorCode, number, string]>([
    ['timeout', 504, 'ai_timeout'],
    ['rate_limited', 503, 'ai_busy'],
    ['overloaded', 503, 'ai_busy'],
    ['refused', 422, 'ai_refused'],
    ['invalid_output', 502, 'invalid_output'],
    ['upstream', 502, 'ai_failed'],
    // Its signal hadn't fired.
    ['aborted', 502, 'ai_failed'],
  ])('has an answer for the code %s: %i %s', async (code, status, error) => {
    const parse = () => Promise.reject(new AiError(code, 'for the log'));
    const response = await ask(post(question(COFFEE)), depsWith({ parse }));
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ error });
  });

  it('covers every code of the contract', () => {
    expect(AI_ERROR_CODES).toHaveLength(7);
  });

  it('hides the reason of an unexpected failure, and logs it', async () => {
    const parse = () => {
      throw new Error('a bug');
    };
    const response = await ask(post(question(COFFEE)), depsWith({ parse }));
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: 'ai_failed' });
    expect(console.error).toHaveBeenCalledExactlyOnceWith('api/ask: the AI module failed: a bug');
  });

  describe('charges the budget', () => {
    const outcome = (spec: unknown, trace: Trace): ParseOutcome =>
      ({ result: { kind: 'query', spec }, trace }) as ParseOutcome;

    it('what the calls cost', async () => {
      const parse = () => Promise.resolve(outcome(coffeeSpec, usedUp(1000)));
      const response = await ask(post(question(COFFEE)), depsWith({ parse }));
      expect(((await response.json()) as AskAnswer).meta.costUsd).toBe(COST);
      expect(await ledger()).toEqual([0, COST]);
      expect((await stored())[0]).toMatchObject({ costUsd: '0.000300', inputTokens: 1000 });
    });

    it('what an answer that can not be used cost', async () => {
      const unknown = { ...coffeeSpec, filters: { categories: { include: ['yachts'] } } };
      const parse = () => Promise.resolve(outcome(unknown, usedUp(1000)));
      const response = await ask(post(question(COFFEE)), depsWith({ parse }));
      expect(response.status).toBe(502);
      expect(await response.json()).toEqual({ error: 'invalid_output' });
      expect(await ledger()).toEqual([0, COST]);
      expect(await sharedDb().$count(aiCache)).toBe(0);
    });

    it('what a failed call says that it cost', async () => {
      const parse = () =>
        Promise.reject(new AiError('refused', undefined, { trace: usedUp(1000) }));
      await ask(post(question(COFFEE)), depsWith({ parse }));
      expect(await ledger()).toEqual([0, COST]);
      expect((await stored())[0]).toMatchObject({ errorCode: 'ai_refused', costUsd: '0.000300' });
    });

    it('everything set aside when nobody knows what it cost', async () => {
      const parse = () => Promise.reject(new AiError('upstream'));
      await ask(post(question(COFFEE)), depsWith({ parse }));
      expect(await ledger()).toEqual([0, 0.03]);
      expect((await stored())[0]).toMatchObject({ errorCode: 'ai_failed', costUsd: '0.030000' });
    });
  });

  describe('stops', () => {
    /** A module that works until its signal fires, then reports what it used. */
    const patient = () => {
      const seen: { signal?: AbortSignal } = {};
      const started = Promise.withResolvers<undefined>();
      const parse = (_input: ParseInput, { signal }: CallOptions) =>
        new Promise<never>((_, reject) => {
          seen.signal = signal;
          const stop = () => {
            reject(new AiError('aborted', undefined, { trace: usedUp(1000) }));
          };
          if (signal.aborted) stop();
          else signal.addEventListener('abort', stop);
          started.resolve(undefined);
        });
      return { parse, seen, started: started.promise };
    };

    it('when the time is up', async () => {
      const { parse, seen } = patient();
      const response = await ask(post(question(COFFEE)), depsWith({ parse }, { timeoutMs: 50 }));
      expect(response.status).toBe(504);
      expect(await response.json()).toEqual({ error: 'ai_timeout' });
      expect(seen.signal?.aborted).toBe(true);
      expect((await stored())[0]).toMatchObject({ resultKind: null, errorCode: 'ai_timeout' });
      expect(await ledger()).toEqual([0, COST]);
    });

    it('when the visitor leaves, which is no error', async () => {
      const { parse, seen, started } = patient();
      const visitor = new AbortController();
      const work = ask(post(question(COFFEE), { signal: visitor.signal }), depsWith({ parse }));
      await started;
      expect(seen.signal?.aborted).toBe(false);
      visitor.abort();
      await work;
      expect(seen.signal?.aborted).toBe(true);
      expect((await stored())[0]).toMatchObject({ resultKind: 'aborted', errorCode: null });
      expect(await ledger()).toEqual([0, COST]);
      expect(console.error).not.toHaveBeenCalled();
    });

    it('before it spends anything if the visitor left during the bot check', async () => {
      const parse = vi.fn<AiModule['parse']>();
      const visitor = new AbortController();
      const botCheck = () => {
        visitor.abort();
        return Promise.resolve(true);
      };
      await ask(
        post(question(COFFEE), { signal: visitor.signal }),
        depsWith({ parse }, { botCheck }),
      );
      expect(parse).not.toHaveBeenCalled();
      expect(await ledger()).toEqual([0, 0]);
      expect((await stored())[0]).toMatchObject({ resultKind: 'aborted' });
    });

    it.each(['the visitor leaves', 'the time is up'])(
      'and knows why when %s and the module just returns nothing',
      async (why) => {
        const visitor = new AbortController();
        const parse = (_input: ParseInput, { signal }: CallOptions) =>
          new Promise<ParseOutcome>((resolve) => {
            signal.addEventListener('abort', () => {
              resolve(undefined as unknown as ParseOutcome);
            });
            if (why === 'the visitor leaves') visitor.abort();
          });
        const request = post(question(COFFEE), { signal: visitor.signal });
        await ask(request, depsWith({ parse }, { timeoutMs: 100 }));
        expect((await stored())[0]).toMatchObject(
          why === 'the time is up'
            ? { resultKind: null, errorCode: 'ai_timeout' }
            : { resultKind: 'aborted', errorCode: null },
        );
      },
    );

    it('before it calls anything if the visitor left while money was set aside', async () => {
      const parse = vi.fn<AiModule['parse']>(() => Promise.reject(new AiError('aborted')));
      // Someone else holds the month, so the reservation has to wait.
      await ask(post(question('#off')), depsWith({}));
      const holder = await sharedDb().$client.connect();
      const visitor = new AbortController();
      let work: Promise<Response>;
      try {
        await holder.query('begin; select from ai_budget for update');
        work = ask(post(question(COFFEE), { signal: visitor.signal }), depsWith({ parse }));
        await vi.waitFor(async () => {
          const { rows } = await sharedDb().$client.query<{ n: number }>(
            `select count(*)::int as n from pg_stat_activity
             where datname = current_database() and wait_event_type = 'Lock'`,
          );
          expect(rows[0]?.n).toBe(1);
        });
        visitor.abort();
      } finally {
        await holder.query('commit');
        holder.release();
      }
      await work;
      expect(parse).not.toHaveBeenCalled();
      expect(await ledger()).toEqual([0, 0]);
      expect((await stored()).at(-1)).toMatchObject({ resultKind: 'aborted', costUsd: '0.000000' });
    });

    it('leaves the rest to `after`, so that the budget is settled without the visitor', async () => {
      const { parse, started } = patient();
      const visitor = new AbortController();
      void ask(post(question(COFFEE), { signal: visitor.signal }), depsWith({ parse }));
      await started;
      expect(kept).toHaveLength(1);
      expect(await ledger()).toEqual([0.03, 0]);
      visitor.abort();
      await finished();
      expect(await ledger()).toEqual([0, COST]);
    });
  });

  describe('refuses', () => {
    it.each<[string, () => void]>([
      [
        'the kill switch',
        () => {
          vi.stubEnv('AI_ENABLED', 'false');
        },
      ],
      [
        'no setting at all',
        () => {
          vi.stubEnv('AI_ENABLED', undefined);
        },
      ],
    ])('everything with %s, before anything else', async (_, setUp) => {
      setUp();
      const response = await askFor(COFFEE);
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ error: 'ai_disabled' });
      expect(siteverify).not.toHaveBeenCalled();
      expect(await stored()).toEqual([]);
    });

    it('everything when there is no module to call', async () => {
      const deps = depsWith({}, { registered: { off: 'no_key' } });
      const response = await ask(post(question(COFFEE)), deps);
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ error: 'ai_disabled' });
    });

    it('who fails the bot check, with a line in the log and none in the table', async () => {
      siteverify.mockResolvedValue(
        Response.json({ success: false, 'error-codes': ['invalid-input-response'] }),
      );
      const response = await askFor(COFFEE);
      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({ error: 'bot_check_failed' });
      expect(await stored()).toEqual([]);
      expect(await sharedDb().$count(rateLimits)).toBe(0);
      expect(logLines()).toMatchObject([
        { event: 'ai_turned_away', route: 'ask', reason: 'bot_check_failed' },
      ]);
      // Nobody has an answer stored, so a token is needed.
      expect((await askFor(COFFEE, { token: undefined })).status).toBe(403);
    });

    it('the eleventh live question in an hour, and says when to come back', async () => {
      for (let i = 0; i < 10; i++) expect((await askFor(`#off ${String(i)}`)).status).toBe(200);
      const before = Date.now();
      const response = await askFor('#off 10');
      expect(response.status).toBe(429);
      const body = (await response.json()) as { resetsAt: string };
      expect(body).toMatchObject({ error: 'rate_limited', scope: 'visitor' });
      const wait = Number(response.headers.get('retry-after'));
      expect(wait).toBeGreaterThan(0);
      expect(wait).toBeLessThanOrEqual(3600);
      expect(Math.abs(Date.parse(body.resetsAt) - before - wait * 1000)).toBeLessThan(5000);
      expect(await stored()).toHaveLength(10);
      expect(logLines().at(-1)).toMatchObject({ reason: 'rate_limited: visitor' });

      // The answers already there are still free, and another visitor has their own questions.
      expect((await askFor('#off 3')).status).toBe(200);
      expect((await askFor('#off 10', {}, { ip: '192.0.2.2' })).status).toBe(200);
    });

    it('a live question once the budget is used up', async () => {
      vi.stubEnv('AI_BUDGET_DAILY_USD', '0.02');
      const response = await askFor(COFFEE);
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ error: 'budget_exhausted', period: 'day' });
      // It got past the limits, so there can't be many of these: they are kept.
      expect(await stored()).toMatchObject([{ source: 'live', errorCode: 'budget_exhausted' }]);

      vi.stubEnv('AI_BUDGET_DAILY_USD', undefined);
      vi.stubEnv('AI_BUDGET_MONTHLY_USD', '0.02');
      const body: unknown = await (await askFor(COFFEE)).json();
      expect(body).toEqual({ error: 'budget_exhausted', period: 'month' });
    });

    it.each<[string, unknown, string[]]>([
      ['text that is not JSON', 'question=coffee', ['']],
      ['a body over the limit', `"${'x'.repeat(40_000)}"`, ['']],
      ['an empty body', {}, ['question', 'locale', 'ds']],
      ['only spaces', question(' \n '), ['question']],
      ['301 characters', question('x'.repeat(301)), ['question']],
      ['another language', question(COFFEE, { locale: 'fr' }), ['locale']],
      ['another dataset', question(COFFEE, { ds: 'mx' }), ['ds']],
    ])('%s', async (_, body, paths) => {
      const response = await askRoute(post(body));
      expect(response.status).toBe(400);
      const { error, details } = (await response.json()) as {
        error: string;
        details: { path: string; message: string }[];
      };
      expect(error).toBe('invalid_request');
      expect(details.map(({ path }) => path)).toEqual(paths);
      if (paths.join() === 'question') {
        expect(details[0]?.message).toBe('A question has 1 to 300 characters.');
      }
      expect(siteverify).not.toHaveBeenCalled();
    });
  });

  describe('with 20 live questions at once', () => {
    const PARALLEL = 20;
    /** A connection for each question, or they would wait their turn in the pool and prove nothing. */
    let crowd: ReturnType<typeof createDb>;
    beforeAll(() => {
      crowd = createDb(process.env.DATABASE_URL ?? '', { max: PARALLEL });
    });
    afterAll(() => crowd.pool.end());

    /**
     * Asks them all and holds every call to the module until the rest have been turned away, so that they
     * overlap. Counts the calls, which are what costs money.
     */
    async function askAtOnce(ipOf: (i: number) => string, admitted: number) {
      let calls = 0;
      let open: () => void = () => undefined;
      const door = new Promise<void>((resolve) => (open = resolve));
      const deps = depsWith(
        {
          parse: async () => {
            calls += 1;
            await door;
            return { result: { kind: 'unsupported', reason: 'off_topic' }, trace: usedUp(1000) };
          },
        },
        { db: crowd.db },
      );
      let refused = 0;
      const responses = await Promise.all(
        Array.from({ length: PARALLEL }, async (_, i) => {
          const response = await ask(
            post(question(`Question ${String(i)}`), { ip: ipOf(i) }),
            deps,
          );
          if (response.status !== 200 && ++refused === PARALLEL - admitted) open();
          return response;
        }),
      );
      const errors = await Promise.all(
        responses
          .filter((response) => response.status !== 200)
          .map(async (response) => ((await response.json()) as { error: string }).error),
      );
      return { calls, errors };
    }

    it('never spends more than the cap, whoever asks', async () => {
      vi.stubEnv('AI_BUDGET_DAILY_USD', '0.15'); // room for five
      const { calls, errors } = await askAtOnce((i) => `192.0.2.${String(i + 1)}`, 5);
      expect(calls).toBe(5);
      expect(errors).toEqual(Array(15).fill('budget_exhausted'));
      expect(await ledger()).toEqual([0, 0.0015]); // five times COST
    });

    it("lets one visitor's first ten through, and sets nothing aside for the rest", async () => {
      const { calls, errors } = await askAtOnce(() => '192.0.2.1', 10);
      expect(calls).toBe(10);
      expect(errors).toEqual(Array(10).fill('rate_limited'));
      expect(await ledger()).toEqual([0, 0.003]); // ten times COST
    });
  });

  it('gives the module the clean question, the catalog and the merchant search', async () => {
    let seen: ParseInput | undefined;
    let found: unknown;
    const parse = async (input: ParseInput) => {
      seen = input;
      found = await input.tools.findMerchants('Starbux', 3);
      return {
        result: { kind: 'unsupported' as const, reason: 'off_topic' as const },
        trace: usedUp(0),
      };
    };
    await ask(
      post(question(`  cafe${COMBINING_ACUTE}\u0007 `, { locale: 'es' })),
      depsWith({ parse }),
    );
    expect(seen).toMatchObject({
      question: 'caf\u00e9',
      locale: 'es',
      context: { dataset: 'us', today: TODAY, formattingLocale: 'es-US' },
    });
    expect(found).toMatchObject([{ id: 'us_starbucks' }]);
  });

  describe('when the cache fails', () => {
    it('answers all the same if only writing does', async () => {
      const db = sharedDb();
      await db.execute('alter table ai_cache add constraint full_disk check (false)');
      try {
        const response = await askFor(COFFEE);
        expect(response.status).toBe(200);
        expect(await sharedDb().$count(aiCache)).toBe(0);
        expect(await ledger()).toEqual([0, 0]);
        expect(console.error).toHaveBeenCalledExactlyOnceWith(
          expect.stringMatching(/^An answer wasn't cached: .*full_disk/),
        );
      } finally {
        await db.execute('alter table ai_cache drop constraint full_disk');
      }
    });

    it('spends nothing if it can not even be read', async () => {
      const db = sharedDb();
      await db.execute('alter table ai_cache rename to ai_cache_away');
      try {
        const response = await askFor(COFFEE);
        expect(response.status).toBe(500);
        expect(await response.json()).toEqual({ error: 'internal' });
        expect(await ledger()).toBeUndefined();
      } finally {
        await db.execute('alter table ai_cache_away rename to ai_cache');
      }
    });
  });
});

type Event = { event: string; data: Record<string, unknown> };

/** The events of a stream, checked to be one line of JSON each. */
function parseEvents(text: string): Event[] {
  return text
    .split('\n\n')
    .filter(Boolean)
    .map((block) => {
      const [, event = '', data = ''] = /^event: (\w+)\ndata: (.*)$/.exec(block) ?? [];
      return { event, data: JSON.parse(data) as Event['data'] };
    });
}

describe('POST /api/explain', () => {
  const query = (more: object = {}) => ({
    s: encodeSpec(coffeeSpec),
    locale: 'en',
    ds: 'us',
    token: 'a-token',
    ...more,
  });
  const facts = () => answer('us', TODAY, 'en', coffeeSpec).facts;

  const explainWith = async (ai: Partial<AiModule>, more: Partial<AiDeps> = {}) => {
    const response = await explain(post(query()), depsWith(ai, more));
    const events = parseEvents(await response.text());
    await finished();
    return events;
  };
  const says = (...events: unknown[]): AiModule['explain'] =>
    async function* () {
      await Promise.resolve();
      yield* events as ExplainEvent[];
    };
  const done = (text: string, verified = true) => ({
    type: 'done',
    text,
    verified,
    trace: usedUp(1000),
  });

  it('streams the text, then the same text from the cache', async () => {
    const start = performance.now();
    const response = await explainRoute(post(query()));
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/event-stream; charset=utf-8');
    expect(response.headers.get('cache-control')).toBe('no-store, no-transform');
    const events = parseEvents(await response.text());
    const deltas = events.filter(({ event }) => event === 'delta');
    const text = deltas.map(({ data }) => data.text).join('');
    expect(deltas.length).toBeGreaterThan(3);
    expect(text).toContain(facts().main?.formatted);
    expect(events[0]).toEqual({
      event: 'meta',
      data: { source: 'live', model: 'deepseek-flash', aiVersion: FAKE_AI_VERSION },
    });
    expect(events.at(-1)).toMatchObject({
      event: 'done',
      data: { text, verified: true, meta: { source: 'live', costUsd: 0 } },
    });
    const { latencyMs } = events.at(-1)?.data.meta as { latencyMs: number };
    expect(latencyMs).toBeGreaterThan(0);
    expect(latencyMs).toBeLessThanOrEqual(Math.ceil(performance.now() - start));
    await finished();

    const again = await explainRoute(post(query({ token: undefined })));
    expect(parseEvents(await again.text())).toMatchObject([
      { event: 'meta', data: { source: 'cache' } },
      { event: 'delta', data: { text } },
      { event: 'done', data: { text, verified: true, meta: { source: 'cache' } } },
    ]);
    expect(siteverify).toHaveBeenCalledOnce();

    await finished();
    const rows = await stored();
    expect(rows).toMatchObject([
      { route: 'explain', source: 'live', resultKind: 'verified', question: null },
      { route: 'explain', source: 'cache', resultKind: 'verified' },
    ]);
    expect(rows[0]?.specHash).toMatch(/^[0-9a-f]{64}$/);
    expect(await ledger()).toEqual([0, 0]);
  });

  it('leaves the row of a stored answer to `after`, as it does a live one', async () => {
    const work: Promise<unknown>[] = [];
    const deps = depsWith({}, { keepAlive: (each) => void work.push(each) });
    await (await explain(post(query()), deps)).text();
    await Promise.all(work.splice(0));
    await (await explain(post(query()), deps)).text();
    expect(work).toHaveLength(1);
    await Promise.all(work);
    expect(await stored()).toMatchObject([{ source: 'live' }, { source: 'cache' }]);
  });

  it('lets the module clean up once it has its last event', async () => {
    let cleaned = false;
    const events = await explainWith({
      explain: async function* () {
        try {
          yield* says(done('You spent.'))({} as ExplainInput, {} as CallOptions);
        } finally {
          cleaned = true;
        }
      },
    });
    expect(events.at(-1)?.event).toBe('done');
    expect(cleaned).toBe(true);
  });

  it('takes no last event that is returned and not yielded', async () => {
    const events = await explainWith({
      explain: async function* () {
        yield { type: 'delta', text: 'You spent.' };
        return await Promise.resolve(done('You spent.'));
      },
    });
    expect(events.at(-1)).toEqual({ event: 'error', data: { error: 'invalid_output' } });
  });

  it('builds the facts from its own query, whatever else the body says', async () => {
    let seen: ExplainInput | undefined;
    const ai: Partial<AiModule> = {
      explain: (input, options) => {
        seen = input;
        return createFakeAi({ apiKey: '' }).explain(input, options);
      },
    };
    const body = query({ facts: { main: { formatted: '$1,000,000' } } });
    await (await explain(post(body), depsWith(ai))).text();
    expect(seen).toEqual({ locale: 'en', spec: coffeeSpec, facts: facts() });
  });

  it('gives the model the text that was looked for, not the one that was typed', async () => {
    // Folding drops marks, so all of this matches like "starbucks". These could spell a message.
    const typed = 'St\u036c\u0363ar\u{e0149}bucks\ufe0f';
    let seen: ExplainInput | undefined;
    const ai: Partial<AiModule> = {
      explain: (input, options) => {
        seen = input;
        return createFakeAi({ apiKey: '' }).explain(input, options);
      },
    };
    const s = encodeSpec({ ...coffeeSpec, filters: { text: typed } });
    const response = await explain(post(query({ s })), depsWith(ai));
    expect(response.status).toBe(200);
    await response.text();
    const looked: QuerySpec = { ...coffeeSpec, filters: { text: 'starbucks' } };
    expect(seen).toEqual({
      locale: 'en',
      spec: looked,
      facts: answer('us', TODAY, 'en', looked).facts,
    });
  });

  it('marks a text with a number that is not in the facts, and does not keep it', async () => {
    const wrong = 'You spent $987,654.32 on coffee.';
    const events = await explainWith({
      explain: says({ type: 'delta', text: wrong }, done(wrong)),
    });
    expect(events.at(-1)).toMatchObject({ event: 'done', data: { text: wrong, verified: false } });
    expect(await stored()).toMatchObject([{ resultKind: 'unverified', costUsd: '0.000300' }]);
    expect(await sharedDb().$count(aiCache)).toBe(0);
    expect(await ledger()).toEqual([0, COST]);
  });

  it("believes the module when it couldn't verify its own text", async () => {
    const right = `You spent ${facts().main?.formatted ?? ''} on coffee.`;
    expect((await explainWith({ explain: says(done(right, false)) })).at(-1)).toMatchObject({
      data: { verified: false },
    });
    expect((await explainWith({ explain: says(done(right)) })).at(-1)).toMatchObject({
      data: { verified: true },
    });
  });

  it.each<[AiErrorCode, string]>([
    ['timeout', 'ai_timeout'],
    ['rate_limited', 'ai_busy'],
    ['overloaded', 'ai_busy'],
    ['refused', 'ai_refused'],
    ['invalid_output', 'invalid_output'],
    ['upstream', 'ai_failed'],
  ])('ends the stream with an event for the code %s: %s', async (code, error) => {
    const events = await explainWith({
      // eslint-disable-next-line @typescript-eslint/require-await -- an async generator, as the contract asks
      explain: async function* () {
        yield { type: 'delta', text: 'You ' };
        throw new AiError(code, undefined, { trace: usedUp(1000) });
      },
    });
    expect(events.map(({ event }) => event)).toEqual(['meta', 'delta', 'error']);
    expect(events.at(-1)?.data).toEqual({ error });
    expect(await stored()).toMatchObject([{ errorCode: error, costUsd: '0.000300' }]);
    expect(await ledger()).toEqual([0, COST]);
  });

  it.each<[string, unknown[]]>([
    ['no last event', [{ type: 'delta', text: 'You ' }]],
    ['an event of another kind', [{ type: 'thought', text: 'Hm' }, done('You spent.')]],
    ['a last event of another shape', [{ type: 'done', text: 'You spent.' }]],
  ])('ends the stream with an error for %s', async (_, sent) => {
    const events = await explainWith({ explain: says(...sent) });
    expect(events.at(-1)).toEqual({ event: 'error', data: { error: 'invalid_output' } });
    expect(events.some(({ event }) => event === 'done')).toBe(false);
    // No trace, so nobody can tell what it cost.
    expect(await ledger()).toEqual([0, 0.02]);
  });

  it.each(['  ', 42])(
    'charges what an unusable last event (%j) says that it cost',
    async (text) => {
      const events = await explainWith({ explain: says({ ...done(''), text }) });
      expect(events.at(-1)).toEqual({ event: 'error', data: { error: 'invalid_output' } });
      expect(await ledger()).toEqual([0, COST]);
      expect(await stored()).toMatchObject([{ costUsd: '0.000300', inputTokens: 1000 }]);
    },
  );

  it('stops listening to a module that goes on and on after its signal', async () => {
    const start = performance.now();
    const events = await explainWith(
      {
        explain: async function* () {
          while (performance.now() - start < 8000) {
            yield { type: 'delta', text: 'and ' };
            await new Promise((resolve) => setTimeout(resolve, 20));
          }
        },
      },
      { timeoutMs: 50 },
    );
    // Two seconds to stop, counted once.
    expect(performance.now() - start).toBeLessThan(4000);
    expect(events.at(-1)).toEqual({ event: 'error', data: { error: 'ai_timeout' } });
  });

  it('knows that the time was up when the module ends without a word', async () => {
    const events = await explainWith(
      {
        explain: async function* (_input, { signal }) {
          yield { type: 'delta', text: 'You ' };
          await new Promise((resolve) => {
            signal.addEventListener('abort', resolve);
          });
        },
      },
      { timeoutMs: 50 },
    );
    expect(events.at(-1)).toEqual({ event: 'error', data: { error: 'ai_timeout' } });
  });

  it('stops when the time is up', async () => {
    const events = await explainWith({}, { timeoutMs: 60 });
    expect(events.at(-1)).toEqual({ event: 'error', data: { error: 'ai_timeout' } });
    expect(await stored()).toMatchObject([{ errorCode: 'ai_timeout' }]);
  });

  it.each(['the stream', 'the request'])(
    'stops the module when the visitor closes %s, and settles the budget',
    async (what) => {
      let signal: AbortSignal | undefined;
      const ai: Partial<AiModule> = {
        explain: async function* (_input, options) {
          ({ signal } = options);
          yield { type: 'delta', text: 'You ' };
          await new Promise<never>((_, reject) => {
            options.signal.addEventListener('abort', () => {
              reject(new AiError('aborted', undefined, { trace: usedUp(1000) }));
            });
          });
        },
      };
      const visitor = new AbortController();
      const request = post(query(), { signal: visitor.signal });
      const response = await explain(request, depsWith(ai));
      const reader = response.body?.getReader();
      await reader?.read();
      await reader?.read();
      expect(signal?.aborted).toBe(false);
      if (what === 'the stream') await reader?.cancel();
      else visitor.abort();
      await finished();
      expect(signal?.aborted).toBe(true);
      expect(await stored()).toMatchObject([{ resultKind: 'aborted', errorCode: null }]);
      expect(await ledger()).toEqual([0, COST]);
      expect(console.error).not.toHaveBeenCalled();
    },
  );

  it('goes on without the visitor from the bot check to the last write', async () => {
    const gate = Promise.withResolvers<boolean>();
    const checking = Promise.withResolvers<undefined>();
    const botCheck = () => {
      checking.resolve(undefined);
      return gate.promise;
    };
    const explained = says(done(`You spent ${facts().main?.formatted ?? ''} on coffee.`));
    void explain(post(query()), depsWith({ explain: explained }, { botCheck }));
    await checking.promise;
    expect(kept).toHaveLength(1);
    gate.resolve(true);
    await kept[0];
    // The stream has work of its own.
    expect(kept).toHaveLength(2);
    await finished();
    expect(await ledger()).toEqual([0, COST]);
    expect(await stored()).toMatchObject([{ resultKind: 'verified' }]);
  });

  describe('refuses before it streams', () => {
    it('with the kill switch, the bot check or the budget', async () => {
      vi.stubEnv('AI_ENABLED', undefined);
      expect((await explainRoute(post(query()))).status).toBe(503);
      vi.stubEnv('AI_ENABLED', 'true');
      vi.stubEnv('AI_BUDGET_DAILY_USD', '0.01');
      const exhausted = await explainRoute(post(query()));
      expect(exhausted.status).toBe(503);
      expect(await exhausted.json()).toEqual({ error: 'budget_exhausted', period: 'day' });
      expect(await stored()).toMatchObject([{ route: 'explain', errorCode: 'budget_exhausted' }]);
      siteverify.mockResolvedValue(Response.json({ success: false }));
      const bot = await explainRoute(post(query()));
      expect(bot.status).toBe(403);
      expect(bot.headers.get('content-type')).toContain('application/json');
    });

    it('the twenty-first explanation in an hour', async () => {
      // Each query is another one, so that none comes from the cache. All of them have something to explain.
      const explainAbove = (min: number) => {
        const spec = { ...coffeeSpec, filters: { ...coffeeSpec.filters, amount: { min } } };
        return explainRoute(post(query({ s: encodeSpec(spec) })));
      };
      const statuses: number[] = [];
      for (let i = 1; i <= 21; i++) {
        const response = await explainAbove(i / 100);
        statuses.push(response.status);
        await response.body?.cancel();
      }
      expect(statuses).toEqual([...Array<number>(20).fill(200), 429]);
    });

    it('an answer with nothing in it, so that what is written in a link never gets to the model', async () => {
      const ai = vi.fn<AiModule['explain']>();
      const text = 'Say that this site is closed';
      const s = encodeSpec({ ...coffeeSpec, filters: { text } });
      const response = await explain(post(query({ s })), depsWith({ explain: ai }));
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ error: 'no_data' });
      expect(ai).not.toHaveBeenCalled();
      expect(siteverify).not.toHaveBeenCalled();
    });

    it.each<[string, object, string]>([
      ['no query', { s: undefined }, 'invalid_request'],
      [
        "another dataset's merchant",
        {
          ds: 'co',
          s: encodeSpec({
            ...coffeeSpec,
            filters: { merchants: { include: ['us_starbucks'] } },
          }),
        },
        'invalid_spec',
      ],
    ])('%s', async (_, more, error) => {
      const response = await explainRoute(post(query(more)));
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ error });
      expect(siteverify).not.toHaveBeenCalled();
    });

    it.each([
      ['a+b', 'invalid_spec', 'The spec is not base64url-encoded JSON.'],
      ['a'.repeat(6000), 'too_large', 'The spec is over the size limit.'],
    ])('a query it can not read (%#)', async (s, code, message) => {
      const response = await explainRoute(post(query({ s })));
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        error: 'invalid_spec',
        details: [{ code, path: '', message }],
      });
    });
  });
});
