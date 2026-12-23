import { DATASET_IDS } from '@/data/catalog';
import { routing } from '@/i18n/routing';
import {
  EvalReportSchema,
  PARSE_TAGS,
  passEvery,
  passRate,
  SPLITS,
  type Difference,
  type EvalReport,
  type ExplainFailure,
  type ExplainMetrics,
  type ParseFailure,
  type ParseMetrics,
  type ParseModel,
  type Problem,
  type Score,
} from '@/server/eval-report';

import { percentile } from '../scripts/bench-lib';

import { launchGate, recommend } from './recommend';
import type { ExplainRun, ParseRun, Run } from './runner';

/** Turns the runs of an eval into its report (plan 9.4), and the report into Markdown. */

const passed = (run: Run) => run.grade.problems.length === 0;

function score(runs: readonly Run[]): Score {
  const byCase = [...Map.groupBy(runs, (run) => run.case.id).values()];
  return {
    cases: byCase.length,
    runs: runs.length,
    passedRuns: runs.filter(passed).length,
    passedCases: byCase.filter((all) => all.every(passed)).length,
  };
}

/** The score of each group that has runs. */
function scoresBy<Key extends string, R extends Run>(
  keys: readonly Key[],
  runs: readonly R[],
  isIn: (run: R, key: Key) => boolean,
): Partial<Record<Key, Score>> {
  const scores: Partial<Record<Key, Score>> = {};
  for (const key of keys) {
    const members = runs.filter((run) => isIn(run, key));
    if (members.length > 0) scores[key] = score(members);
  }
  return scores;
}

const mean = (values: readonly number[]) =>
  values.reduce((sum, value) => sum + value, 0) / values.length;
const share = <T>(all: readonly T[], is: (each: T) => boolean) =>
  all.length === 0 ? null : all.filter(is).length / all.length;
const percentiles = (ms: readonly number[]) => ({
  p50: Math.round(percentile(ms, 50)),
  p95: Math.round(percentile(ms, 95)),
});

function common(runs: readonly Run[]) {
  const tokens = (kind: 'inputTokens' | 'outputTokens' | 'cacheReadTokens' | 'cacheWriteTokens') =>
    Math.round(
      mean(runs.map(({ trace }) => trace?.calls.reduce((sum, call) => sum + call[kind], 0) ?? 0)),
    );
  return {
    score: score(runs),
    byLocale: scoresBy(routing.locales, runs, (run, locale) => run.case.locale === locale),
    byDataset: scoresBy(DATASET_IDS, runs, (run, dataset) => run.case.dataset === dataset),
    errorRate: share(runs, (run) => run.error !== null) ?? 0,
    repairRate: share(runs, (run) => (run.trace?.repairs ?? 0) > 0) ?? 0,
    latencyMs: percentiles(runs.map((run) => run.ms)),
    meanUsd: mean(runs.map((run) => run.usd)),
    meanTokens: {
      input: tokens('inputTokens'),
      output: tokens('outputTokens'),
      cacheRead: tokens('cacheReadTokens'),
      cacheWrite: tokens('cacheWriteTokens'),
    },
  };
}

/** Of the answers of a kind, how many should have been; and of those that should have been, how many were. */
function precisionRecall(runs: readonly ParseRun[], kind: 'clarify' | 'unsupported') {
  const said = runs.filter((run) => run.grade.actual?.kind === kind);
  const due = runs.filter((run) => run.case.expect.kind === kind);
  return {
    precision: share(said, (run) => run.case.expect.kind === kind),
    recall: share(due, (run) => run.grade.actual?.kind === kind),
  };
}

function parseMetrics(runs: readonly ParseRun[]): ParseMetrics {
  const named = (run: ParseRun) => run.case.mentions !== undefined;
  const searched = (run: ParseRun) => run.searches > 0;
  return {
    ...common(runs),
    byTag: scoresBy(PARSE_TAGS, runs, (run, tag) => run.case.tags.includes(tag)),
    clarify: precisionRecall(runs, 'clarify'),
    unsupported: precisionRecall(runs, 'unsupported'),
    tools: {
      recall: share(runs.filter(named), searched),
      falseUse: share(
        runs.filter((run) => !named(run)),
        searched,
      ),
    },
  };
}

function explainMetrics(runs: readonly ExplainRun[]): ExplainMetrics {
  const first = runs.flatMap(({ firstTextMs }) => (firstTextMs === null ? [] : [firstTextMs]));
  return {
    ...common(runs),
    verifiedRate: share(runs, (run) => run.grade.verified) ?? 0,
    firstTextMs: first.length > 0 ? percentiles(first) : null,
  };
}

/** The cases that failed at least once, each with its first failure. */
function failures<R extends Run, F>(
  runs: readonly R[],
  describe: (first: R) => F,
): (F & ReturnType<typeof failed>)[] {
  return [...Map.groupBy(runs, (run) => run.case.id).values()].flatMap((all) => {
    const bad = all.filter((run) => !passed(run));
    const [first] = bad;
    return first ? [{ ...describe(first), ...failed(first, all.length, bad.length) }] : [];
  });
}

function failed(first: Run, runs: number, failedRuns: number) {
  const { id, split, locale, dataset, today } = first.case;
  const { problems } = first.grade;
  return { id, split, locale, dataset, today, runs, failedRuns, problems, error: first.error };
}

const parseFailures = (runs: readonly ParseRun[]): ParseFailure[] =>
  failures(runs, ({ case: { tags, question, expect }, grade: { actual, diff } }) => ({
    tags,
    question,
    expected: expect,
    actual,
    diff,
  }));

const explainFailures = (runs: readonly ExplainRun[]): ExplainFailure[] =>
  failures(runs, ({ case: { spec }, figures, grade: { text } }) => ({ spec, figures, text }));

function perModel<R extends Run, Metrics, Failure>(
  runs: readonly R[],
  label: (run: R) => string,
  measure: (runs: readonly R[]) => Metrics,
  fail: (runs: readonly R[]) => Failure[],
) {
  return [...Map.groupBy(runs, label)].map(([model, all]) => {
    const [dev, test] = SPLITS.map((split) => {
      const members = all.filter((run) => run.case.split === split);
      return members.length > 0 ? measure(members) : null;
    });
    return { model, all: measure(all), dev: dev ?? null, test: test ?? null, failures: fail(all) };
  });
}

export type About = Pick<
  EvalReport,
  'createdAt' | 'sha' | 'dirty' | 'impl' | 'aiVersion' | 'split' | 'runs' | 'everyCase' | 'complete'
>;

/** The report of a run, checked against its own schema. */
export function buildReport(runs: readonly Run[], about: About): EvalReport {
  // The fake answers the same for any model, so it isn't shown as one.
  const label = (run: Run) => (about.impl === 'fake' ? 'fake' : run.model);
  const parse = runs.filter((run) => run.suite === 'parse');
  const explain = runs.filter((run) => run.suite === 'explain');
  const report = {
    v: 1 as const,
    ...about,
    totalUsd: runs.reduce((sum, run) => sum + run.usd, 0),
    parse: perModel(parse, label, parseMetrics, parseFailures),
    explain: perModel(explain, label, explainMetrics, explainFailures),
  };
  return EvalReportSchema.parse({ ...report, recommended: recommend(report) });
}

// Markdown, for a pull request's comment and whoever opens the file.

const percent = (value: number | null) => (value === null ? '–' : `${(value * 100).toFixed(1)}%`);
const ms = (value: number) => `${String(value)} ms`;
const usd = (value: number) => `USD ${value.toFixed(4)}`;
/** Table cells hold questions and texts, which may have pipes or line breaks. */
const cell = (text: string) => text.replace(/\s+/g, ' ').replaceAll('|', '\\|');
/**
 * What a model wrote, as code: in a comment on GitHub a mention would notify someone, and a link or an image
 * would load.
 */
const quoted = (text: string) => `\`${cell(text).replaceAll('`', "'")}\``;

function table(head: readonly string[], rows: readonly (readonly string[])[]): string {
  const line = (cells: readonly string[]) => `| ${cells.join(' | ')} |`;
  return [line(head), line(head.map(() => '---')), ...rows.map(line)].join('\n');
}

const problemText = ({ code, detail }: Problem) => (detail ? `${code} (${quoted(detail)})` : code);
const diffText = ({ field, expected, actual }: Difference) =>
  `${field}: ${quoted(expected)} → ${quoted(actual)}`;

/** How many failures of each model the summary lists. The JSON has them all. */
const LISTED = 15;

function failureList(
  title: string,
  model: string,
  all: readonly { id: string; failedRuns: number; runs: number; text: string }[],
): string[] {
  if (all.length === 0) return [];
  const rest = all.length - LISTED;
  return [
    `### ${title} on ${model}: ${String(all.length)}`,
    [
      ...all
        .slice(0, LISTED)
        .map((f) => `- **${f.id}** (${String(f.failedRuns)} of ${String(f.runs)} runs): ${f.text}`),
      ...(rest > 0 ? [`- and ${String(rest)} more, in the JSON report.`] : []),
    ].join('\n'),
  ];
}

/** pass^k by tag, language and dataset, a column per model. */
function groupRows(models: readonly ParseModel[]): string[][] {
  const row = (name: string, of: (metrics: ParseMetrics) => Score | undefined) => [
    name,
    ...models.map(({ all }) => {
      const each = of(all);
      return each ? `${percent(passEvery(each))} of ${String(each.cases)}` : '–';
    }),
  ];
  return [
    ...PARSE_TAGS.map((tag) => row(tag, ({ byTag }) => byTag[tag])),
    ...routing.locales.map((locale) => row(locale, ({ byLocale }) => byLocale[locale])),
    ...DATASET_IDS.map((id) => row(id, ({ byDataset }) => byDataset[id])),
  ];
}

export function toMarkdown(report: EvalReport): string {
  const k = `pass^${String(report.runs)}`;
  const chosen = (suite: 'parse' | 'explain', model: string) => {
    const pick = report.recommended[suite];
    if (pick?.model !== model) return model;
    return `${model} **(${pick.qualifies ? 'recommended' : 'best, but misses the rule'})**`;
  };
  const scoreCells = ({ score: s }: ParseMetrics | ExplainMetrics) => [
    `${percent(passRate(s))} (${String(s.passedRuns)}/${String(s.runs)})`,
    `${percent(passEvery(s))} (${String(s.passedCases)}/${String(s.cases)})`,
  ];
  const gate = launchGate(report);
  const sections = [
    '## Eval report',
    [
      `Commit ${report.sha}${report.dirty ? ' with uncommitted changes' : ''}`,
      `module ${quoted(report.aiVersion)}`,
      `split ${report.split}`,
      `${String(report.runs)} run${report.runs === 1 ? '' : 's'} per case`,
      usd(report.totalUsd),
      report.createdAt,
    ].join(' · '),
    ...(report.impl === 'fake'
      ? ['**The fake answered.** This says that the graders work, and nothing about a model.']
      : []),
    ...(report.complete ? [] : ['**Incomplete:** it stopped at the cost cap.']),
    ...(report.everyCase ? [] : ['Only some of the cases ran.']),
  ];
  if (report.parse.length > 0) {
    sections.push(
      '### Parse',
      table(
        ['Model', 'Pass rate', k, `Test ${k}`, 'p50', 'p95', 'Cost', 'Repairs', 'Errors'],
        report.parse.map(({ model, all, test }) => [
          chosen('parse', model),
          ...scoreCells(all),
          percent(test && passEvery(test.score)),
          ms(all.latencyMs.p50),
          ms(all.latencyMs.p95),
          usd(all.meanUsd),
          percent(all.repairRate),
          percent(all.errorRate),
        ]),
      ),
      table([k, ...report.parse.map(({ model }) => model)], groupRows(report.parse)),
      table(
        [
          'Model',
          'Clarify precision / recall',
          'Unsupported precision / recall',
          'Merchant tool used when named / when not',
          'Tokens in / out / cache read / cache write',
        ],
        report.parse.map(({ model, all }) => [
          model,
          `${percent(all.clarify.precision)} / ${percent(all.clarify.recall)}`,
          `${percent(all.unsupported.precision)} / ${percent(all.unsupported.recall)}`,
          `${percent(all.tools.recall)} / ${percent(all.tools.falseUse)}`,
          Object.values(all.meanTokens).map(String).join(' / '),
        ]),
      ),
    );
  }
  if (report.explain.length > 0) {
    sections.push(
      '### Explain',
      table(
        ['Model', 'Pass rate', k, 'Verified', 'First text p50', 'p95', 'Cost', 'Errors'],
        report.explain.map(({ model, all }) => [
          chosen('explain', model),
          ...scoreCells(all),
          percent(all.verifiedRate),
          all.firstTextMs ? ms(all.firstTextMs.p50) : '–',
          ms(all.latencyMs.p95),
          usd(all.meanUsd),
          percent(all.errorRate),
        ]),
      ),
    );
  }
  if (gate) {
    sections.push(
      '### Launch gate',
      table(
        ['', 'What', 'Needs', 'Has'],
        gate.map(({ ok, what, needs, value }) => [ok ? '✓' : '✗', what, needs, value]),
      ),
      'The gate also needs `pnpm test:contract --real` to pass, which no eval can tell.',
    );
  }
  for (const { model, failures: all } of report.parse) {
    sections.push(
      ...failureList(
        'Parse failures',
        model,
        all.map((f) => ({
          ...f,
          text: [
            quoted(f.question),
            f.problems.map(problemText).join(', '),
            ...f.diff.map(diffText),
          ].join('; '),
        })),
      ),
    );
  }
  for (const { model, failures: all } of report.explain) {
    sections.push(
      ...failureList(
        'Explain failures',
        model,
        all.map((f) => ({
          ...f,
          text: [f.problems.map(problemText).join(', '), ...(f.text ? [quoted(f.text)] : [])].join(
            '; ',
          ),
        })),
      ),
    );
  }
  return `${sections.join('\n\n')}\n`;
}
