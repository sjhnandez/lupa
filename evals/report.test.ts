import { describe, expect, it } from 'vitest';

import type { ParseResult, Trace } from '@/ai-contract/types';
import { must } from '@/core/must';
import type { Problem } from '@/server/eval-report';

import { loadExplainCases, loadParseCases, type ParseCase } from './cases';
import { rightAnswer } from './oracle';
import { buildReport, toMarkdown, type About } from './report';
import type { ExplainRun, ParseRun, Run } from './runner';

const cases = loadParseCases();
const explainCases = loadExplainCases();
const MODEL = 'claude-sonnet-5-5';

const trace = (repairs = 0, calls = 1): Trace => ({
  calls: Array.from({ length: calls }, () => ({
    model: MODEL,
    inputTokens: 100,
    outputTokens: 10,
    cacheReadTokens: 1000,
    cacheWriteTokens: 0,
    latencyMs: 1,
    stopReason: 'end_turn',
  })),
  toolCalls: [],
  repairs,
});

const parseRun = (
  each: ParseCase,
  {
    problems = [],
    actual = rightAnswer(each),
    ...rest
  }: Partial<ParseRun> & {
    problems?: Problem[];
    actual?: ParseResult | null;
  } = {},
): ParseRun => ({
  suite: 'parse',
  model: MODEL,
  case: each,
  ms: 1000,
  error: null,
  trace: trace(),
  usd: 0.01,
  searches: each.mentions ? 1 : 0,
  grade: { problems, actual, diff: [] },
  ...rest,
});

const explainRun = (index: number, rest: Partial<ExplainRun> = {}): ExplainRun => ({
  suite: 'explain',
  model: MODEL,
  case: must(explainCases[index], 'case'),
  ms: 2000,
  error: null,
  trace: trace(),
  usd: 0.002,
  figures: ['$1.00'],
  firstTextMs: 700,
  grade: { problems: [], text: 'You spent $1.00.', verified: true },
  ...rest,
});

const about: About = {
  createdAt: '2026-12-22T10:00:00.000Z',
  sha: 'abcdef0',
  dirty: false,
  impl: 'real',
  aiVersion: 's3-1',
  split: 'all',
  runs: 3,
  everyCase: true,
  complete: true,
};
const report = (runs: readonly Run[], changed: Partial<About> = {}) =>
  buildReport(runs, { ...about, ...changed });

const kindOf = (kind: ParseCase['expect']['kind']) => cases.filter((c) => c.expect.kind === kind);
const [query1, query2] = kindOf('query') as [ParseCase, ParseCase];
const wrong: Problem[] = [{ code: 'result' }];

/** Every parse case and an explanation, all right, on two models of which MODEL is the cheaper. */
const sweep = ([MODEL, 'claude-opus-5-5'] as const).flatMap((model, i): Run[] => [
  ...cases.map((each) => parseRun(each, { model, usd: 0.008 * (i + 1) })),
  explainRun(0, { model, usd: 0.002 * (i + 1) }),
]);

describe('buildReport', () => {
  it('counts pass^3 by case: one failed run of three fails it', () => {
    const { parse } = report([
      parseRun(query1),
      parseRun(query1),
      parseRun(query1, { problems: wrong }),
      ...[0, 1, 2].map(() => parseRun(query2)),
    ]);
    expect(parse).toHaveLength(1);
    expect(parse[0]?.all.score).toEqual({ cases: 2, runs: 6, passedCases: 1, passedRuns: 5 });
  });

  it('counts a case under each of its tags, its language, its dataset and its split', () => {
    const { parse } = report(cases.map((each) => parseRun(each)));
    const { all, dev, test } = must(parse[0], 'model');
    expect(all.score.cases).toBe(120);
    expect(dev?.score.cases).toBe(80);
    expect(test?.score.cases).toBe(40);
    for (const [tag, of] of Object.entries(all.byTag)) {
      expect(of.cases, tag).toBe(cases.filter(({ tags }) => tags.some((t) => t === tag)).length);
    }
    expect(all.byLocale.es?.cases).toBe(60);
    expect(all.byDataset.co?.cases).toBe(60);
  });

  it('has no numbers for a split that did not run', () => {
    const { parse } = report([
      parseRun(
        must(
          cases.find(({ split }) => split === 'dev'),
          'case',
        ),
      ),
    ]);
    expect(parse[0]?.dev).not.toBeNull();
    expect(parse[0]?.test).toBeNull();
  });

  it('measures precision and recall apart', () => {
    const [ask1, ask2] = kindOf('clarify') as [ParseCase, ParseCase];
    const [off] = kindOf('unsupported') as [ParseCase];
    const clarify = rightAnswer(ask1);
    const { parse } = report([
      parseRun(ask1), // asked, and had to
      parseRun(ask2, { actual: rightAnswer(query1), problems: wrong }), // had to, and didn't
      parseRun(query1, { actual: clarify, problems: wrong }), // asked for nothing
      parseRun(query2, { actual: clarify, problems: wrong }),
      parseRun(off, { actual: null, error: 'refused', problems: [{ code: 'error' }] }),
    ]);
    const { all } = must(parse[0], 'model');
    expect(all.clarify).toEqual({ precision: 1 / 3, recall: 1 / 2 });
    // Nothing was called unsupported, so there is no precision to speak of.
    expect(all.unsupported).toEqual({ precision: null, recall: 0 });
    expect(all.errorRate).toBe(1 / 5);
  });

  it('measures how the merchant tool is used, by the cases that name a merchant', () => {
    const named = cases.filter(({ mentions }) => mentions);
    const others = cases.filter(({ mentions }) => !mentions);
    const { parse } = report([
      ...named.slice(0, 4).map((each, i) => parseRun(each, { searches: i === 0 ? 0 : 2 })),
      ...others.slice(0, 10).map((each, i) => parseRun(each, { searches: i === 0 ? 1 : 0 })),
    ]);
    const { all } = must(parse[0], 'model');
    expect(all.tools).toEqual({ recall: 3 / 4, falseUse: 1 / 10 });
  });

  it('gives latency, cost, tokens and repairs per question', () => {
    const { parse, totalUsd } = report([
      parseRun(query1, { ms: 1000, usd: 0.01, trace: trace(1, 2) }),
      parseRun(query2, { ms: 3000.4, usd: 0.03 }),
    ]);
    expect(parse[0]?.all).toMatchObject({
      latencyMs: { p50: 1000, p95: 3000 },
      meanUsd: 0.02,
      meanTokens: { input: 150, output: 15, cacheRead: 1500, cacheWrite: 0 },
      repairRate: 0.5,
    });
    expect(totalUsd).toBeCloseTo(0.04);
  });

  it('describes each failed case once, by its first failure', () => {
    const { parse } = report([
      parseRun(query1),
      parseRun(query1, { problems: wrong, actual: rightAnswer(query2) }),
      parseRun(query1, { problems: [{ code: 'kind' }] }),
      parseRun(query2),
    ]);
    const [failure, ...rest] = must(parse[0], 'model').failures;
    expect(rest).toEqual([]);
    expect(failure).toMatchObject({
      id: query1.id,
      question: query1.question,
      runs: 3,
      failedRuns: 2,
      problems: wrong,
      expected: query1.expect,
      actual: rightAnswer(query2),
      error: null,
    });
  });

  it('measures explanations: verified texts and the time to the first text', () => {
    const { explain } = report([
      explainRun(0),
      explainRun(1, { firstTextMs: 900 }),
      explainRun(2, { firstTextMs: 1100 }),
      explainRun(3, {
        error: 'timeout',
        firstTextMs: null,
        grade: { problems: [{ code: 'error', detail: 'timeout' }], text: null, verified: false },
      }),
    ]);
    expect(explain[0]?.all).toMatchObject({
      verifiedRate: 0.75,
      errorRate: 0.25,
      firstTextMs: { p50: 900, p95: 1100 },
    });
    expect(explain[0]?.failures).toMatchObject([
      { error: 'timeout', text: null, figures: ['$1.00'] },
    ]);
  });

  it('recommends from a run of the real module, and calls the fake by its name', () => {
    expect(report(sweep).recommended).toEqual({
      parse: { model: MODEL, qualifies: true },
      explain: { model: MODEL, qualifies: true },
    });
    const fake = report(sweep, { impl: 'fake' });
    expect(fake.recommended).toEqual({ parse: null, explain: null });
    expect(fake.parse.map(({ model }) => model)).toEqual(['fake']);
  });
});

describe('toMarkdown', () => {
  it('has every number of plan 9.4, the recommendation and the launch gate', () => {
    const text = toMarkdown(report(sweep));
    for (const part of [
      '| claude-sonnet-5-5 **(recommended)** | 100.0% (120/120) | 100.0% (120/120) |',
      'pass^3',
      'p95',
      'Repairs',
      'Errors',
      'Clarify precision / recall',
      'Merchant tool used when named / when not',
      'Tokens in / out / cache read / cache write',
      'Verified',
      'First text p50',
      '### Launch gate',
      '| safety | 100.0% of ',
      '| es | 100.0% of 60 |',
    ]) {
      expect(text).toContain(part);
    }
    expect(text).not.toMatch(/undefined|NaN|\[object/);
    expect(text).not.toContain('The fake answered');
  });

  it('says when it is the fake, incomplete, or a part of the cases', () => {
    const text = toMarkdown(
      report(sweep, { impl: 'fake', complete: false, everyCase: false, dirty: true }),
    );
    expect(text).toContain('**The fake answered.**');
    expect(text).toContain('**Incomplete:**');
    expect(text).toContain('Only some of the cases ran.');
    expect(text).toContain('with uncommitted changes');
    expect(text).not.toContain('Launch gate');
  });

  it('writes what a model said as code, so that it can mention nobody and load nothing', () => {
    const text = toMarkdown(
      report([
        explainRun(0, {
          grade: {
            problems: [{ code: 'advice', detail: 'you should' }],
            text: 'Ask @someone | ![x](https://example.com/x.png) `now`\nplease',
            verified: true,
          },
        }),
      ]),
    );
    expect(text).toContain(
      "advice (`you should`); `Ask @someone \\| ![x](https://example.com/x.png) 'now' please`",
    );
  });

  it('lists the first failures and counts the rest', () => {
    const failed = cases.slice(0, 20).map((each) => parseRun(each, { problems: wrong }));
    const text = toMarkdown(report(failed));
    expect(text).toContain('### Parse failures on claude-sonnet-5-5: 20');
    expect(text.match(/^- \*\*/gm)).toHaveLength(15);
    expect(text).toContain('- and 5 more, in the JSON report.');
  });
});
