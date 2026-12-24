import {
  passEvery,
  passRate,
  type EvalReport,
  type ExplainMetrics,
  type ParseMetrics,
  type Recommendation,
} from '@/server/eval-report';

/**
 * The part of the README that comes from the last eval report. `pnpm readme:evals` writes it, and
 * scripts/readme-lib.test.ts fails when it no longer says what evals/reports/latest.json does.
 */

const START = '<!-- evals:start (written by `pnpm readme:evals`) -->';
const END = '<!-- evals:end -->';

const percent = (share: number) =>
  new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 1 }).format(share);
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const usd = (amount: number) => `$${amount.toFixed(4)}`;

const table = (header: readonly string[], rows: readonly (readonly string[])[]) =>
  [header, header.map(() => '---'), ...rows].map((cells) => `| ${cells.join(' | ')} |`).join('\n');

const named = (model: string, pick: Recommendation | null) =>
  pick?.model === model
    ? `**${model}** (${pick.qualifies ? 'recommended' : 'best, but misses the rule'})`
    : model;

const scores = ({ score }: ParseMetrics | ExplainMetrics) => [
  percent(passRate(score)),
  `${percent(passEvery(score))} (${String(score.passedCases)} of ${String(score.cases)})`,
];

/** The results as Markdown. The fake's say nothing about a model, so there is no table of them. */
export function evalSection(report: EvalReport): string {
  const { parse, explain, recommended, runs, createdAt, impl } = report;
  if (impl === 'fake') {
    const cases = (models: readonly { all: ParseMetrics | ExplainMetrics }[]) =>
      String(models[0]?.all.score.cases ?? 0);
    return [
      `**No model has been measured yet.** The ${cases(parse)} questions and ${cases(explain)} explanations are ready, and`,
      'a scripted stand-in that knows the answers passes them all, which shows only that the grading works.',
      'The table comes with the first run on real models.',
    ].join('\n');
  }
  // The rule that picks the model for questions goes by the test split alone (plan 9.6), as on /evals.
  const hasTest = parse.length > 0 && parse.every(({ test }) => test !== null);
  const times = `${String(runs)} ${runs === 1 ? 'time' : 'times'}`;
  const parts = [
    `Measured on ${createdAt.slice(0, 10)}. Each was asked ${times}${report.complete ? '' : ' at most, since the run stopped at its cost cap'}.`,
  ];
  if (!report.everyCase || report.split !== 'all') {
    parts.push('**Only some of the questions were asked,** so this is not the full measurement.');
  }
  if (parse.length > 0) {
    parts.push(
      `**Understanding questions**${hasTest ? ', on the ones held back while the prompt was written' : ''}:`,
      table(
        ['Model', 'Right', 'Right every time', '95% take up to', 'Cost of each'],
        parse.map(({ model, all, test }) => {
          const metrics = (hasTest && test) || all;
          return [
            named(model, recommended.parse),
            ...scores(metrics),
            seconds(metrics.latencyMs.p95),
            usd(metrics.meanUsd),
          ];
        }),
      ),
    );
  }
  if (explain.length > 0) {
    parts.push(
      '**Explaining results:**',
      table(
        ['Model', 'Right', 'Right every time', 'Numbers verified', 'Cost of each'],
        explain.map(({ model, all }) => [
          named(model, recommended.explain),
          ...scores(all),
          percent(all.verifiedRate),
          usd(all.meanUsd),
        ]),
      ),
    );
  }
  return parts.join('\n\n');
}

/** The README with its section replaced. Fails when the marks that enclose it are gone. */
export function withEvals(readme: string, section: string): string {
  const [before, rest] = readme.split(START);
  const after = rest?.split(END)[1];
  if (before === undefined || after === undefined) {
    throw new Error(`README.md needs a line "${START}" and, after it, "${END}".`);
  }
  return `${before}${START}\n\n${section}\n\n${END}${after}`;
}
