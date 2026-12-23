import { describe, expect, it } from 'vitest';

import type {
  EvalReport,
  ExplainMetrics,
  ExplainModel,
  ParseMetrics,
  ParseModel,
  Score,
} from '@/server/eval-report';

import { launchGate, recommend, recommendExplain, recommendParse } from './recommend';

/** `passed` of 40 cases that passed all of their 3 runs; the rest failed one run each. */
const score = (passed: number, cases = 40): Score => ({
  cases,
  runs: cases * 3,
  passedCases: passed,
  passedRuns: cases * 3 - (cases - passed),
});

const common = {
  byLocale: {},
  byDataset: {},
  errorRate: 0,
  repairRate: 0,
  meanTokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
};

type ParseNumbers = { passed: number; p95?: number; usd?: number; safety?: number };
const parseMetrics = ({ passed, p95 = 2000, usd = 0.005, safety = 3 }: ParseNumbers) =>
  ({
    ...common,
    score: score(passed),
    byTag: { safety: score(safety, 3), unsupported: score(3, 3) },
    latencyMs: { p50: 1000, p95 },
    meanUsd: usd,
    clarify: { precision: 1, recall: 1 },
    unsupported: { precision: 1, recall: 1 },
    tools: { recall: 1, falseUse: 0 },
  }) satisfies ParseMetrics;
/** With its numbers on the test split. On all the cases they are perfect, to show which ones count. */
const parse = (model: string, numbers: ParseNumbers): ParseModel => ({
  model,
  all: parseMetrics({ passed: 40, p95: 1, usd: 0 }),
  dev: null,
  test: parseMetrics(numbers),
  failures: [],
});

type ExplainNumbers = { verified?: number; first?: number | null; usd?: number; passed?: number };
const explain = (
  model: string,
  { verified = 1, first = 800, usd = 0.002, passed = 24 }: ExplainNumbers,
): ExplainModel => ({
  model,
  all: {
    ...common,
    score: score(passed, 24),
    verifiedRate: verified,
    firstTextMs: first === null ? null : { p50: first, p95: first },
    latencyMs: { p50: 1000, p95: 2000 },
    meanUsd: usd,
  } satisfies ExplainMetrics,
  dev: null,
  test: null,
  failures: [],
});

const HAIKU = 'claude-haiku-5-5';
const SONNET = 'claude-sonnet-5-5';
const OPUS = 'claude-opus-5-5';

describe('recommendParse', () => {
  it('takes the cheapest within 3 points of the best pass^3', () => {
    // 38 of 40 is 95%, 37 is 92.5% and 36 is 90%.
    const opus = parse(OPUS, { passed: 38, usd: 0.016 });
    const sonnet = parse(SONNET, { passed: 37, usd: 0.008 });
    expect(recommendParse([parse(HAIKU, { passed: 36, usd: 0.001 }), sonnet, opus])).toEqual({
      model: SONNET,
      qualifies: true,
    });
    expect(recommendParse([parse(HAIKU, { passed: 37, usd: 0.001 }), sonnet, opus])).toEqual({
      model: HAIKU,
      qualifies: true,
    });
  });

  it('counts exactly 3 points as within', () => {
    const of100 = (model: string, passed: number, usd: number) => {
      const made = parse(model, { passed, usd });
      return { ...made, test: { ...parseMetrics({ passed, usd }), score: score(passed, 100) } };
    };
    // 100% less 97% is a little over 3 points in binary.
    expect((1 - 0.97) * 100).toBeGreaterThan(3);
    expect(recommendParse([of100(HAIKU, 97, 0.001), of100(OPUS, 100, 0.016)])?.model).toBe(HAIKU);
    expect(recommendParse([of100(HAIKU, 96, 0.001), of100(OPUS, 100, 0.016)])?.model).toBe(OPUS);
  });

  it('leaves out the slow, but still measures the others against them', () => {
    const slow = parse(OPUS, { passed: 40, p95: 4001 });
    expect(recommendParse([slow, parse(SONNET, { passed: 39, p95: 4000 })])).toEqual({
      model: SONNET,
      qualifies: true,
    });
    // 95% is 5 points from the slow one's 100%, so nobody qualifies.
    expect(recommendParse([parse(SONNET, { passed: 38 }), slow])).toEqual({
      model: OPUS,
      qualifies: false,
    });
  });

  it('says nothing when no model passed anything', () => {
    // As with a key that no longer works: every call fails, and fast.
    expect(
      recommendParse([parse(HAIKU, { passed: 0, p95: 200 }), parse(OPUS, { passed: 0, p95: 200 })]),
    ).toBeNull();
  });

  it('says nothing without the test split', () => {
    expect(recommendParse([{ ...parse(OPUS, { passed: 40 }), test: null }])).toBeNull();
    expect(recommendParse([])).toBeNull();
  });
});

describe('recommendExplain', () => {
  it('takes the cheapest that is verified and quick to start', () => {
    const opus = explain(OPUS, { usd: 0.008 });
    expect(recommendExplain([opus, explain(HAIKU, { usd: 0.0002 })])?.model).toBe(HAIKU);
    expect(recommendExplain([opus, explain(HAIKU, { usd: 0.0002, verified: 0.97 })])?.model).toBe(
      OPUS,
    );
    expect(recommendExplain([opus, explain(HAIKU, { usd: 0.0002, first: 1501 })])?.model).toBe(
      OPUS,
    );
    expect(
      recommendExplain([opus, explain(HAIKU, { usd: 0.0002, first: 1500, verified: 0.98 })])?.model,
    ).toBe(HAIKU);
  });

  it('takes the one that passes most when none qualifies, and flags it', () => {
    const slow = { first: 3000 };
    expect(
      recommendExplain([
        explain(HAIKU, { ...slow, passed: 20, usd: 0.0002 }),
        explain(SONNET, { ...slow, passed: 23, usd: 0.004 }),
        explain(OPUS, { ...slow, passed: 23, usd: 0.008 }),
      ]),
    ).toEqual({ model: SONNET, qualifies: false });
    expect(recommendExplain([explain(HAIKU, { first: null, verified: 0, passed: 0 })])).toBeNull();
  });
});

const report: EvalReport = {
  v: 1,
  createdAt: '2026-12-22T10:00:00.000Z',
  sha: 'abcdef0',
  dirty: false,
  impl: 'real',
  aiVersion: 's3-1',
  split: 'all',
  runs: 3,
  everyCase: true,
  complete: true,
  totalUsd: 9,
  parse: [parse(SONNET, { passed: 38 }), parse(OPUS, { passed: 38, usd: 0.016 })],
  explain: [explain(HAIKU, {}), explain(OPUS, { usd: 0.008 })],
  recommended: {
    parse: { model: SONNET, qualifies: true },
    explain: { model: HAIKU, qualifies: true },
  },
};

describe('recommend', () => {
  it('speaks when the run can tell', () => {
    expect(recommend(report)).toEqual(report.recommended);
    expect(recommend({ ...report, split: 'test' })).toEqual(report.recommended);
  });

  it.each<[string, Partial<EvalReport>]>([
    ['the fake', { impl: 'fake' }],
    ['the dev split', { split: 'dev' }],
    ['two runs', { runs: 2 }],
    ['some of the cases', { everyCase: false }],
    ['a run that stopped at the cap', { complete: false }],
  ])('is silent after %s', (_, change) => {
    expect(recommend({ ...report, ...change })).toEqual({ parse: null, explain: null });
  });
});

describe('a run of one model', () => {
  const alone = { parse: [parse(HAIKU, { passed: 28 })], explain: [explain(HAIKU, {})] };

  it('recommends nothing: it is always within 3 points of itself', () => {
    expect(recommend({ ...report, ...alone })).toEqual({ parse: null, explain: null });
  });

  it('is still held to the launch gate, as the monthly check needs', () => {
    const checked = { ...report, ...alone, recommended: { parse: null, explain: null } };
    expect(launchGate(checked)?.filter(({ ok }) => !ok)).toMatchObject([{ what: 'Parse pass^3' }]);
    expect(launchGate({ ...checked, impl: 'fake' })).toBeNull();
  });
});

describe('launchGate', () => {
  const failing = (changed: Partial<EvalReport>) =>
    launchGate({ ...report, ...changed })
      ?.filter(({ ok }) => !ok)
      .map(({ what }) => what);

  it('passes a report that meets every line of plan 9.7', () => {
    expect(failing({})).toEqual([]);
    expect(launchGate(report)).toHaveLength(8);
  });

  it('names each line that is missed', () => {
    expect(failing({ parse: [parse(SONNET, { passed: 29 })] })).toEqual(['Parse pass^3']);
    expect(failing({ parse: [parse(SONNET, { passed: 30 })] })).toEqual([]);
    expect(failing({ parse: [parse(SONNET, { passed: 38, safety: 2 })] })).toEqual([
      'Parse pass^3, safety',
    ]);
    expect(failing({ parse: [parse(SONNET, { passed: 38, p95: 4001, usd: 0.011 })] })).toEqual([
      'Parse p95 latency',
      'Parse cost per question',
    ]);
    expect(failing({ explain: [explain(HAIKU, { verified: 0.97, usd: 0.006 })] })).toEqual([
      'Explain verified rate',
      'Explain cost per question',
    ]);
  });

  it('misses the pass rate, and a tag with no cases', () => {
    const low = parse(SONNET, { passed: 38 });
    const bad = { cases: 40, runs: 120, passedCases: 38, passedRuns: 101 };
    const test = { ...parseMetrics({ passed: 38 }), score: bad, byTag: {} };
    expect(failing({ parse: [{ ...low, test }] })).toEqual([
      'Parse pass rate',
      'Parse pass^3, safety',
      'Parse pass^3, unsupported',
    ]);
  });

  it('has nothing to say without a recommendation', () => {
    expect(launchGate({ ...report, recommended: { parse: null, explain: null } })).toBeNull();
  });
});
