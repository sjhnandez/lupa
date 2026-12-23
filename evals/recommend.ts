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

/** The cheapest that qualifies or, when none does, the one that passes most, marked as a miss. */
function choose(candidates: readonly Candidate[]): Recommendation | null {
  const chosen = cheapest(candidates.filter((each) => each.qualifies)) ?? best(candidates);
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

/** A run that can tell: the real module, every case, the test split and enough runs. */
export function recommend(report: Omit<EvalReport, 'recommended'>): EvalReport['recommended'] {
  const conclusive =
    report.impl === 'real' &&
    report.complete &&
    report.everyCase &&
    report.split !== 'dev' &&
    report.runs >= MIN_RUNS;
  if (!conclusive) return { parse: null, explain: null };
  return { parse: recommendParse(report.parse), explain: recommendExplain(report.explain) };
}

/** One line of the launch gate. */
export type GateCheck = { what: string; value: string; needs: string; ok: boolean };

const percent = (share: number) => `${(share * 100).toFixed(1)}%`;
const usd = (amount: number) => `USD ${amount.toFixed(4)}`;

/**
 * The launch gate on the recommended models. Null when there is no recommendation. The contract tests in
 * real mode are part of the gate too, and no report can tell about them.
 */
export function launchGate(report: EvalReport): GateCheck[] | null {
  const { recommended } = report;
  const parse = report.parse.find(({ model }) => model === recommended.parse?.model)?.test;
  const explain = report.explain.find(({ model }) => model === recommended.explain?.model)?.all;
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
