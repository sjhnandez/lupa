import { z } from 'zod';

import { ParseOutcomeSchema } from '@/ai-contract/schemas';
import { AI_ERROR_CODES } from '@/ai-contract/errors';
import { QuerySpecSchema } from '@/core/spec';
import { DATASET_IDS } from '@/data/catalog/datasets';
import { routing } from '@/i18n/routing';

/**
 * An eval report (plan 9.4): what `pnpm eval` writes to evals/reports/ and the /evals page reads. The
 * words the cases use are here too, since a failure in a report says what its case expected.
 */

export const SPLITS = ['dev', 'test'] as const;
export type Split = (typeof SPLITS)[number];

/** What a parse case tests. A case's first tag is the one the counts of plan 9.1 go by. */
export const PARSE_TAGS = [
  'filter-basic',
  'amount',
  'period',
  'aggregate',
  'compare',
  'merchant-lookup',
  'clarify',
  'exclusion',
  'unsupported',
  'safety',
] as const;
export type ParseTag = (typeof PARSE_TAGS)[number];

const { result } = ParseOutcomeSchema.shape;
const { dimension, options } = result.options[1].shape;
const { reason } = result.options[2].shape;

export const ExpectationSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('query'), spec: QuerySpecSchema }),
  z.strictObject({
    kind: z.literal('clarify'),
    dimension,
    /** An option that must be among the ones offered, when the rules say which. */
    acceptable: options.element.optional(),
  }),
  z.strictObject({
    kind: z.literal('unsupported'),
    /** Any of these will do. */
    reasons: z.array(reason).min(1),
  }),
]);
export type Expectation = z.infer<typeof ExpectationSchema>;

const Count = z.int().nonnegative();
const Usd = z.number().nonnegative();
const Milliseconds = z.number().nonnegative();
const Share = z.number().min(0).max(1);
const Percentiles = z.strictObject({ p50: Milliseconds, p95: Milliseconds });

/** Each case runs `k` times: the pass rate is over runs, and pass^k over cases that passed every time. */
const ScoreSchema = z.strictObject({
  cases: z.int().positive(),
  runs: z.int().positive(),
  passedCases: Count,
  passedRuns: Count,
});
export type Score = z.infer<typeof ScoreSchema>;

const common = {
  score: ScoreSchema,
  byLocale: z.partialRecord(z.enum(routing.locales), ScoreSchema),
  byDataset: z.partialRecord(z.enum(DATASET_IDS), ScoreSchema),
  /** Runs that ended in an error instead of an answer. */
  errorRate: Share,
  /** Runs where the module had to send its own output back to be fixed. */
  repairRate: Share,
  latencyMs: Percentiles,
  /** Per question, on average. */
  meanUsd: Usd,
  meanTokens: z.strictObject({
    input: z.number().nonnegative(),
    output: z.number().nonnegative(),
    cacheRead: z.number().nonnegative(),
    cacheWrite: z.number().nonnegative(),
  }),
};

/** Null when nothing was there to be right or wrong about. */
const PrecisionRecall = z.strictObject({ precision: Share.nullable(), recall: Share.nullable() });

const ParseMetricsSchema = z.strictObject({
  ...common,
  byTag: z.partialRecord(z.enum(PARSE_TAGS), ScoreSchema),
  clarify: PrecisionRecall,
  unsupported: PrecisionRecall,
  /** How often the merchant tool is used on cases that name a merchant, and on those that don't. */
  tools: z.strictObject({ recall: Share.nullable(), falseUse: Share.nullable() }),
});
export type ParseMetrics = z.infer<typeof ParseMetricsSchema>;

const ExplainMetricsSchema = z.strictObject({
  ...common,
  /** Texts the module called verified and whose numbers really are in the facts. */
  verifiedRate: Share,
  /** Null when no run got as far as its first text. */
  firstTextMs: Percentiles.nullable(),
});
export type ExplainMetrics = z.infer<typeof ExplainMetricsSchema>;

/** One field where the expected and the actual query part, both with their defaults filled in. */
const DifferenceSchema = z.strictObject({
  field: z.string(),
  expected: z.string(),
  actual: z.string(),
});
export type Difference = z.infer<typeof DifferenceSchema>;

/** `unexpected` is a failure the contract doesn't allow: anything thrown that isn't an AiError. */
export const RUN_ERRORS = [...AI_ERROR_CODES, 'unexpected'] as const;
export type RunError = (typeof RUN_ERRORS)[number];

/** What a grader can find wrong (evals/graders/). The page says each in the reader's language. */
export const PROBLEM_CODES = [
  /** It ended in an error: `error` says which. */
  'error',
  /** It broke the contract or its limits: `detail` says how. */
  'contract',
  'slow',
  // Parse.
  'kind',
  'reason',
  'result',
  'dimension',
  'options',
  // Explain.
  'unverified',
  'language',
  'main_figure',
  /** `detail` is the phrase. */
  'advice',
] as const;
const ProblemSchema = z.strictObject({
  code: z.enum(PROBLEM_CODES),
  detail: z.string().optional(),
});
export type Problem = z.infer<typeof ProblemSchema>;

const failed = {
  id: z.string(),
  split: z.enum(SPLITS),
  locale: z.enum(routing.locales),
  dataset: z.enum(DATASET_IDS),
  today: z.iso.date(),
  runs: z.int().positive(),
  failedRuns: z.int().positive(),
  /** Of the first run that failed, as is the rest. */
  problems: z.array(ProblemSchema).min(1),
  error: z.enum(RUN_ERRORS).nullable(),
};

const ParseFailureSchema = z.strictObject({
  ...failed,
  tags: z.array(z.enum(PARSE_TAGS)),
  question: z.string(),
  expected: ExpectationSchema,
  /** Null when it ended in an error, or with something that is no answer. */
  actual: result.nullable(),
  diff: z.array(DifferenceSchema),
});
export type ParseFailure = z.infer<typeof ParseFailureSchema>;

const ExplainFailureSchema = z.strictObject({
  ...failed,
  spec: QuerySpecSchema,
  /** The figures of which the text has to give one, as written. */
  figures: z.array(z.string()),
  text: z.string().nullable(),
});
export type ExplainFailure = z.infer<typeof ExplainFailureSchema>;

/** What a model did on every case of the run, and on each split by itself. */
const scoped = <Metrics extends z.ZodType, Failure extends z.ZodType>(
  metrics: Metrics,
  failure: Failure,
) =>
  z.strictObject({
    /** A model id, or `fake`. */
    model: z.string().min(1),
    all: metrics,
    dev: metrics.nullable(),
    test: metrics.nullable(),
    failures: z.array(failure),
  });

const ParseModelSchema = scoped(ParseMetricsSchema, ParseFailureSchema);
export type ParseModel = z.infer<typeof ParseModelSchema>;
const ExplainModelSchema = scoped(ExplainMetricsSchema, ExplainFailureSchema);
export type ExplainModel = z.infer<typeof ExplainModelSchema>;

/** What a model has to meet to be recommended (plan 9.6): evals/recommend.ts applies it, and /evals says it. */
export const PARSE_RULE = { pointsFromBest: 3, p95Ms: 4000 } as const;
export const EXPLAIN_RULE = { verifiedRate: 0.98, firstTextMs: 1500 } as const;

/** `qualifies` is false when no model met the rule and this is only the best of them (plan 9.6). */
const RecommendationSchema = z.strictObject({ model: z.string(), qualifies: z.boolean() });
export type Recommendation = z.infer<typeof RecommendationSchema>;

export const EvalReportSchema = z.strictObject({
  v: z.literal(1),
  createdAt: z.iso.datetime(),
  /** The commit it ran on, and whether files had changed since. */
  sha: z.string().regex(/^[0-9a-f]{7,40}$/),
  dirty: z.boolean(),
  impl: z.enum(['fake', 'real']),
  aiVersion: z.string().min(1),
  split: z.enum([...SPLITS, 'all']),
  /** How many times each case ran: the k of pass^k. */
  runs: z.int().positive(),
  /** False when only some of the split's cases ran: `--tags` or `--sample`. */
  everyCase: z.boolean(),
  /** False when it stopped at the cost cap. */
  complete: z.boolean(),
  totalUsd: Usd,
  parse: z.array(ParseModelSchema),
  explain: z.array(ExplainModelSchema),
  /** Null when the run can't tell: the fake, a part of the cases, too few runs, no test split. */
  recommended: z.strictObject({
    parse: RecommendationSchema.nullable(),
    explain: RecommendationSchema.nullable(),
  }),
});
export type EvalReport = z.infer<typeof EvalReportSchema>;

export const passRate = ({ passedRuns, runs }: Score) => passedRuns / runs;
export const passEvery = ({ passedCases, cases }: Score) => passedCases / cases;
