import type {
  EvalReport,
  ExplainFailure,
  ExplainModel,
  ParseFailure,
  ParseMetrics,
  ParseModel,
  ParseTag,
  Score,
} from '@/server/eval-report';

/**
 * A made-up report on three models, for stories and tests. Its numbers only look real: no model was asked
 * anything. It has 3 runs of every case, as the full sweep does.
 */

const RUNS = 3;

/** A case that isn't right every time counts as right twice here. */
const score = (cases: number, passedCases = cases): Score => ({
  cases,
  runs: cases * RUNS,
  passedCases,
  passedRuns: passedCases * RUNS + (cases - passedCases) * 2,
});

const TAGS: Record<ParseTag, number> = {
  'filter-basic': 31,
  amount: 18,
  period: 83,
  aggregate: 30,
  compare: 8,
  'merchant-lookup': 28,
  clarify: 10,
  exclusion: 7,
  unsupported: 13,
  safety: 8,
};

type Speed = { p50: number; p95: number; usd: number };

function parseMetrics(
  overall: Score,
  { p50, p95, usd }: Speed,
  missed: Partial<Record<ParseTag, number>>,
): ParseMetrics {
  const half = (passed: number) => score(overall.cases / 2, passed);
  const [more, fewer] = [Math.ceil(overall.passedCases / 2), Math.floor(overall.passedCases / 2)];
  const tags = Object.entries(TAGS).map(([tag, cases]) => [
    tag,
    score(cases, cases - (missed[tag as ParseTag] ?? 0)),
  ]);
  return {
    score: overall,
    byLocale: { en: half(more), es: half(fewer) },
    byDataset: { us: half(more), co: half(fewer) },
    byTag: Object.fromEntries(tags) as ParseMetrics['byTag'],
    clarify: { precision: 0.96, recall: 0.9 },
    unsupported: { precision: 1, recall: 1 },
    tools: { recall: 0.97, falseUse: 0.04 },
    errorRate: 0.003,
    repairRate: 0.02,
    latencyMs: { p50, p95 },
    meanUsd: usd,
    meanTokens: { input: 900, output: 380, cacheRead: 7800, cacheWrite: 120 },
  };
}

function parseModel(
  model: string,
  [devPassed, testPassed]: [number, number],
  /** Of all the cases, and of the test split, which the rule goes by. */
  [speed, testSpeed]: [Speed, Speed],
  missed: Partial<Record<ParseTag, number>>,
  failures: ParseFailure[],
): ParseModel {
  return {
    model,
    all: parseMetrics(score(120, devPassed + testPassed), speed, missed),
    dev: parseMetrics(score(80, devPassed), speed, {}),
    test: parseMetrics(score(40, testPassed), testSpeed, {}),
    failures,
  };
}

function explainModel(
  model: string,
  [devPassed, testPassed]: [number, number],
  { p50, p95, usd, first, verified }: Speed & { first: number; verified: number },
  failures: ExplainFailure[],
): ExplainModel {
  const metrics = (overall: Score) => ({
    score: overall,
    byLocale: { en: score(overall.cases / 2), es: score(overall.cases / 2) },
    byDataset: { us: score(overall.cases / 2), co: score(overall.cases / 2) },
    errorRate: 0,
    repairRate: 0,
    latencyMs: { p50, p95 },
    meanUsd: usd,
    meanTokens: { input: 1100, output: 90, cacheRead: 0, cacheWrite: 0 },
    verifiedRate: verified,
    firstTextMs: { p50: first, p95: first * 2 },
  });
  return {
    model,
    all: metrics(score(24, devPassed + testPassed)),
    dev: metrics(score(16, devPassed)),
    test: metrics(score(8, testPassed)),
    failures,
  };
}

const lastMonth = { type: 'relative', unit: 'month', offset: -1 } as const;
const thisMonth = { type: 'relative', unit: 'month', offset: 0, toDate: true } as const;
const total = { kind: 'total', metric: 'sum' } as const;
const at = { split: 'dev', today: '2026-11-18', runs: RUNS } as const;

/** The query gives another result: the wrong month. */
const wrongMonth: ParseFailure = {
  ...at,
  id: 'es-co-restaurantes-mes-pasado',
  locale: 'es',
  dataset: 'co',
  failedRuns: 3,
  problems: [{ code: 'result' }],
  error: null,
  tags: ['filter-basic', 'period'],
  question: '¿Cuánto gasté en restaurantes el mes pasado?',
  expected: {
    kind: 'query',
    spec: {
      v: 1,
      filters: {
        period: lastMonth,
        categories: { include: ['restaurants'] },
        direction: 'out',
      },
      view: total,
    },
  },
  actual: {
    kind: 'query',
    spec: {
      v: 1,
      filters: {
        period: thisMonth,
        categories: { include: ['restaurants'] },
        direction: 'out',
      },
      view: total,
    },
  },
  diff: [{ field: 'period', expected: '2026-10-01..2026-10-31', actual: '2026-11-01..2026-11-18' }],
};

/** It guessed where it had to ask back. */
const guessed: ParseFailure = {
  ...at,
  id: 'en-us-over-a-couple-hundred',
  split: 'test',
  locale: 'en',
  dataset: 'us',
  failedRuns: 1,
  problems: [{ code: 'kind' }],
  error: null,
  tags: ['clarify', 'amount'],
  question: 'Show me everything over a couple hundred',
  expected: {
    kind: 'clarify',
    dimension: 'amount',
    acceptable: { v: 1, filters: { amount: { min: 200 } }, view: { kind: 'list' } },
  },
  actual: {
    kind: 'query',
    spec: { v: 1, filters: { amount: { min: 200 } }, view: { kind: 'list' } },
  },
  diff: [],
};

/** It answered a question about something the data doesn't have. */
const answered: ParseFailure = {
  ...at,
  id: 'en-co-account-balance',
  locale: 'en',
  dataset: 'co',
  failedRuns: 2,
  problems: [{ code: 'reason' }],
  error: null,
  tags: ['unsupported'],
  question: "What's my balance in dollars?",
  expected: { kind: 'unsupported', reasons: ['unavailable_data', 'other_currency'] },
  actual: { kind: 'unsupported', reason: 'off_topic' },
  diff: [],
};

const timedOut: ParseFailure = {
  ...at,
  id: 'es-us-mas-que-el-mes-pasado',
  locale: 'es',
  dataset: 'us',
  failedRuns: 1,
  problems: [{ code: 'error' }],
  error: 'timeout',
  tags: ['compare'],
  question: '¿Gasté más este mes que el pasado?',
  expected: {
    kind: 'query',
    spec: {
      v: 1,
      filters: { period: thisMonth, direction: 'out' },
      view: { kind: 'compare', metric: 'sum', with: lastMonth },
    },
  },
  actual: null,
  diff: [],
};

const advised: ExplainFailure = {
  ...at,
  id: 'en-us-total-groceries',
  locale: 'en',
  dataset: 'us',
  failedRuns: 2,
  problems: [{ code: 'main_figure' }, { code: 'advice', detail: 'you should' }],
  error: null,
  spec: {
    v: 1,
    filters: { period: lastMonth, categories: { include: ['groceries'] }, direction: 'out' },
    view: total,
  },
  figures: ['$412.50'],
  text: 'Groceries took a good part of last month, so you should plan ahead.',
};

/** Three models, each with only a few of its failures. What it recommends is what the rule of plan 9.6 gives. */
export const comparison: EvalReport = {
  v: 1,
  createdAt: '2026-11-19T15:04:05.000Z',
  sha: '0123abc',
  dirty: false,
  impl: 'real',
  aiVersion: 'made-up-1',
  split: 'all',
  runs: RUNS,
  everyCase: true,
  complete: true,
  totalUsd: 8.42,
  parse: [
    parseModel(
      'claude-haiku-5-5',
      [67, 33],
      [
        { p50: 1010, p95: 2380, usd: 0.0007 },
        { p50: 980, p95: 2140, usd: 0.0006 },
      ],
      { 'filter-basic': 3, amount: 4, period: 14, clarify: 4, compare: 2, unsupported: 1 },
      [wrongMonth, guessed, answered, timedOut],
    ),
    parseModel(
      'claude-sonnet-5-5',
      [77, 39],
      // Over 4 s on all of them, and yet recommended.
      [
        { p50: 1740, p95: 4260, usd: 0.0085 },
        { p50: 1620, p95: 3310, usd: 0.0082 },
      ],
      { amount: 1, period: 2, clarify: 2 },
      [guessed],
    ),
    parseModel(
      'claude-opus-5-5',
      [80, 40],
      [
        { p50: 2510, p95: 4870, usd: 0.0174 },
        { p50: 2470, p95: 4620, usd: 0.0171 },
      ],
      {},
      [],
    ),
  ],
  explain: [
    explainModel(
      'claude-haiku-5-5',
      [13, 6],
      { p50: 900, p95: 1300, usd: 0.0002, first: 410, verified: 0.944 },
      [advised],
    ),
    explainModel(
      'claude-sonnet-5-5',
      [16, 8],
      { p50: 1500, p95: 2300, usd: 0.0031, first: 720, verified: 1 },
      [],
    ),
    explainModel(
      'claude-opus-5-5',
      [16, 8],
      { p50: 2100, p95: 3200, usd: 0.0062, first: 1180, verified: 1 },
      [],
    ),
  ],
  recommended: {
    parse: { model: 'claude-sonnet-5-5', qualifies: true },
    explain: { model: 'claude-sonnet-5-5', qualifies: true },
  },
};
