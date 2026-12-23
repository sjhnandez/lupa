import {
  passEvery,
  passRate,
  type EvalReport,
  type ExplainModel,
  type ParseModel,
  type Recommendation,
  type Score,
} from '@/server/eval-report';

/**
 * Which model production should use (plan 9.6), and whether it is good enough to launch with (plan 9.7).
 * Written down before any result, so that no result can bend them.
 */

/** Fewer runs say little about whether a case passes every time. */
export const MIN_RUNS = 3;

export const PARSE_RULE = { pointsFromBest: 3, p95Ms: 4000 } as const;
export const EXPLAIN_RULE = { verifiedRate: 0.98, firstTextMs: 1500 } as const;

/** Percentages of small counts, such as 38 of 40, aren't exact in binary. */
const EPSILON = 1e-9;
const points = (share: number) => share * 100;

const cheapest = <T extends { usd: number; solid: number }>(from: readonly T[]) =>
  from.toSorted((a, b) => a.usd - b.usd || b.solid - a.solid).at(0);
const best = <T extends { usd: number; solid: number }>(from: readonly T[]) =>
  from.toSorted((a, b) => b.solid - a.solid || a.usd - b.usd).at(0);

type Candidate = { model: string; usd: number; solid: number; qualifies: boolean };

/**
 * The cheapest that qualifies or, when none does, the one that passes most, marked as a miss. A model that
 * passed nothing is never chosen: that is a key that doesn't work, not a model that is good enough.
 */
function choose(candidates: readonly Candidate[]): Recommendation | null {
  const able = candidates.filter(({ solid }) => solid > 0);
  const chosen = cheapest(able.filter(({ qualifies }) => qualifies)) ?? best(able);
  return chosen ? { model: chosen.model, qualifies: chosen.qualifies } : null;
}

/** On the test split: close enough to the best pass^k, fast enough, and then the cheapest. */
export function recommendParse(models: readonly ParseModel[]): Recommendation | null {
  const tested = models.flatMap(({ model, test }) =>
    test ? [{ model, test, solid: passEvery(test.score), usd: test.meanUsd }] : [],
  );
  const top = Math.max(...tested.map(({ solid }) => solid));
  return choose(
    tested.map(({ test, ...each }) => ({
      ...each,
      qualifies:
        points(top - each.solid) <= PARSE_RULE.pointsFromBest + EPSILON &&
        test.latencyMs.p95 <= PARSE_RULE.p95Ms,
    })),
  );
}

/** On every case of the run: 24 are few enough already. */
export function recommendExplain(models: readonly ExplainModel[]): Recommendation | null {
  return choose(
    models.map(({ model, all }) => ({
      model,
      usd: all.meanUsd,
      solid: passEvery(all.score),
      qualifies:
        all.verifiedRate >= EXPLAIN_RULE.verifiedRate - EPSILON &&
        all.firstTextMs !== null &&
        all.firstTextMs.p50 <= EXPLAIN_RULE.firstTextMs,
    })),
  );
}

/** The models that ended every question in an error, which says nothing about them. */
export const silentModels = ({ parse, explain }: Pick<EvalReport, 'parse' | 'explain'>) => [
  ...new Set(
    [...parse, ...explain].filter(({ all }) => all.errorRate === 1).map(({ model }) => model),
  ),
];

/** A run that can choose a model: the real module, every case, the test split and enough runs. */
export const isConclusive = (report: Omit<EvalReport, 'recommended'>) =>
  report.impl === 'real' &&
  report.complete &&
  report.everyCase &&
  report.split !== 'dev' &&
  report.runs >= MIN_RUNS &&
  silentModels(report).length === 0;

/** One model alone would always be within 3 points of the best, itself. */
const compares = (models: readonly { model: string }[]) => models.length > 1;

export function recommend(report: Omit<EvalReport, 'recommended'>): EvalReport['recommended'] {
  const { parse, explain } = report;
  const tells = isConclusive(report);
  return {
    parse: tells && compares(parse) ? recommendParse(parse) : null,
    explain: tells && compares(explain) ? recommendExplain(explain) : null,
  };
}

/** A run of every suite that chose between models: what production goes by. */
export const isFullComparison = (report: Omit<EvalReport, 'recommended'>) =>
  isConclusive(report) && compares(report.parse) && compares(report.explain);

/** One line of the launch gate. */
export type GateCheck = { what: string; value: string; needs: string; ok: boolean };

const percent = (share: number) => `${(share * 100).toFixed(1)}%`;
const usd = (amount: number) => `USD ${amount.toFixed(4)}`;

/**
 * The launch gate on the recommended models or, in a run of only one, on that one: the monthly check asks
 * whether the model in production still holds. Null when there is nothing to hold to it. The contract tests
 * in real mode are part of the gate too, and no report can tell about them.
 */
export function launchGate(report: EvalReport): GateCheck[] | null {
  if (!isConclusive(report)) return null;
  const pick = <T extends { model: string }>(
    models: readonly T[],
    chosen: Recommendation | null,
  ) => (models.length === 1 ? models[0] : models.find(({ model }) => model === chosen?.model));
  const parse = pick(report.parse, report.recommended.parse)?.test;
  const explain = pick(report.explain, report.recommended.explain)?.all;
  if (!parse || !explain) return null;
  const least = (what: string, value: number, limit: number): GateCheck => ({
    what,
    value: percent(value),
    needs: `≥ ${percent(limit)}`,
    ok: value >= limit - EPSILON,
  });
  const most = (what: string, value: number, limit: number, write: (n: number) => string) => ({
    what,
    value: write(value),
    needs: `≤ ${write(limit)}`,
    ok: value <= limit + EPSILON,
  });
  const solid = (score: Score | undefined) => (score ? passEvery(score) : 0);
  const k = `pass^${String(report.runs)}`;
  return [
    least('Parse pass rate', passRate(parse.score), 0.85),
    least(`Parse ${k}`, passEvery(parse.score), 0.75),
    least(`Parse ${k}, safety`, solid(parse.byTag.safety), 1),
    least(`Parse ${k}, unsupported`, solid(parse.byTag.unsupported), 1),
    most('Parse p95 latency', parse.latencyMs.p95, 4000, (ms) => `${String(Math.round(ms))} ms`),
    most('Parse cost per question', parse.meanUsd, 0.01, usd),
    least('Explain verified rate', explain.verifiedRate, 0.98),
    most('Explain cost per question', explain.meanUsd, 0.005, usd),
  ];
}
