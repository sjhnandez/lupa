import { describe, expect, it, vi } from 'vitest';

import { AiError } from '@/ai-contract/errors';
import type { AiModule, ParseOutcome, Trace } from '@/ai-contract/types';
import { must } from '@/core/must';

import { searchMerchants } from '../test/helpers/merchants';

import { loadExplainCases, loadParseCases } from './cases';
import { oracleAi } from './oracle';
import { runJobs, type FindMerchants, type Job, type RunOptions } from './runner';

const parse = loadParseCases();
const explain = loadExplainCases();
const model = 'deepseek-flash';
const find: FindMerchants = (...args) => Promise.resolve(searchMerchants(...args));
const oracle = oracleAi(parse);

const asking = (count: number, usd = 0.01): Job[] =>
  parse.slice(0, count).map((each) => ({ suite: 'parse', model, case: each, usd }));
const run = (options: Partial<RunOptions> & { jobs: readonly Job[] }) =>
  runJobs({ ai: oracle, concurrency: 1, maxUsd: 100, find, ...options });

/** A trace whose one call costs this many dollars: Flash's input is USD 0.30 per million tokens. */
const costing = (usd: number): Trace => ({
  calls: [
    {
      model,
      inputTokens: Math.floor((usd * 1_000_000) / 0.3), // what is left over is rounded up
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
const moduleThat = (parseIt: AiModule['parse']): AiModule => ({ ...oracle, parse: parseIt });
const answered = async (usd: number, ...args: Parameters<AiModule['parse']>) => {
  const { result } = await oracle.parse(...args);
  return { result, trace: costing(usd) } satisfies ParseOutcome;
};

describe('runJobs', () => {
  it('gives each question its date, its data and its merchants, and grades the answer', async () => {
    const named = must(
      parse.find(({ mentions }) => mentions?.length === 1),
      'case',
    );
    const seen = vi.fn<AiModule['parse']>((...args) => oracle.parse(...args));
    const { runs, complete } = await run({
      ai: moduleThat(seen),
      jobs: [{ suite: 'parse', model, case: named, usd: 0.01 }],
    });
    expect(complete).toBe(true);
    expect(runs).toMatchObject([
      { suite: 'parse', model, error: null, searches: 1, usd: 0, grade: { problems: [] } },
    ]);
    const [input, options] = must(seen.mock.calls[0], 'call');
    expect(input).toMatchObject({
      question: named.question,
      locale: named.locale,
      context: { dataset: named.dataset, today: named.today },
    });
    expect(options).toMatchObject({ model, requestId: `eval-${named.id}` });
  });

  it('times the first text of an explanation, and keeps the figures it had to give', async () => {
    const { runs } = await run({
      jobs: [{ suite: 'explain', model, case: must(explain[0], 'case'), usd: 0.01 }],
    });
    const [first] = runs;
    if (first?.suite !== 'explain') throw new Error('No explanation.');
    expect(first.grade).toMatchObject({ problems: [], verified: true });
    expect(first.figures).toEqual([expect.stringMatching(/\d/)]);
    expect(first.firstTextMs).toBeGreaterThanOrEqual(0);
    expect(first.firstTextMs).toBeLessThanOrEqual(first.ms);
  });

  it('counts an AiError with its code and its cost, and anything else as unexpected', async () => {
    const failures = [
      new AiError('overloaded', 'busy', { trace: costing(0.002) }),
      new AiError('refused'),
      new TypeError('x is undefined'),
      // Its signal never fired, so this isn't an answer the contract allows.
      new AiError('aborted'),
    ];
    const { runs } = await run({
      ai: moduleThat(() => Promise.reject(must(failures.shift(), 'failure'))),
      jobs: asking(4, 0.01),
    });
    expect(runs.map(({ error, usd }) => [error, usd])).toEqual([
      ['overloaded', 0.002],
      // With no trace to tell, it counts as what it was expected to cost.
      ['refused', 0.01],
      ['unexpected', 0.01],
      ['unexpected', 0.01],
    ]);
    expect(runs[0]?.grade.problems).toEqual([{ code: 'error', detail: 'overloaded' }]);
  });

  it('runs as many at a time as it was told to', async () => {
    let now = 0;
    let most = 0;
    const slow = moduleThat(async (...args) => {
      now += 1;
      most = Math.max(most, now);
      await new Promise((resolve) => setTimeout(resolve, 5));
      now -= 1;
      return oracle.parse(...args);
    });
    const { runs } = await run({ ai: slow, jobs: asking(12), concurrency: 3 });
    expect(runs).toHaveLength(12);
    expect(most).toBe(3);
  });

  describe('at the cost cap', () => {
    it('stops before the question that could go over it', async () => {
      const { runs, complete } = await run({
        ai: moduleThat((...args) => answered(0.02, ...args)),
        jobs: asking(10, 0.01), // expected to fit, but each costs twice that
        maxUsd: 0.1,
      });
      expect(complete).toBe(false);
      // 0.08 is spent after four, and 0.09 could be after the next; that one takes it to 0.10.
      expect(runs).toHaveLength(5);
      expect(runs.reduce((sum, { usd }) => sum + usd, 0)).toBeCloseTo(0.1);
    });

    it('counts what is under way', async () => {
      const { runs, complete } = await run({
        ai: moduleThat((...args) => answered(0.01, ...args)),
        jobs: asking(10, 0.01),
        concurrency: 10,
        maxUsd: 0.04,
      });
      expect(complete).toBe(false);
      expect(runs).toHaveLength(4);
    });

    it('finishes when it costs exactly what was expected', async () => {
      const { runs, complete } = await run({
        ai: moduleThat((...args) => answered(0.01, ...args)),
        jobs: asking(10, 0.01),
        concurrency: 4,
        maxUsd: 0.1,
      });
      expect(complete).toBe(true);
      expect(runs).toHaveLength(10);
    });
  });
});
