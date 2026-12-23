/**
 * What `pnpm eval` does. scripts/eval.ts loads this through Vite, so that it can import src/ai/ as the app
 * does.
 */
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';

import { z } from 'zod';

// Not with import() further down: Vite's runner is closed by the time `main` runs.
import type { AiModule, ModelId } from '@/ai-contract/types';
import { isModelId } from '@/core/pricing';
import { createDb } from '@/db/client';
import { findMerchants } from '@/db/find-merchants';
import { runMigrations } from '@/db/migrate';
import { reasonFor } from '@/db/reason';
import { seedCatalog } from '@/db/seed';
import { aiConfig } from '@/server/ai-config';
import { EvalReportSchema, PARSE_TAGS, type EvalReport } from '@/server/eval-report';

import { loadExplainCases, loadParseCases, type ExplainCase, type ParseCase } from '../evals/cases';
import { usdPerQuestion, type Suite } from '../evals/estimate';
import { oracleAi } from '../evals/oracle';
import { isFullComparison, launchGate, silentModels } from '../evals/recommend';
import { buildReport, toMarkdown } from '../evals/report';
import { runJobs, type FindMerchants, type Job } from '../evals/runner';
import { searchMerchants } from '../test/helpers/merchants';
import { startPostgres } from '../test/helpers/postgres';

import { readOptions, USAGE, type EvalOptions } from './eval-options';
import { isStub, moduleToAsk } from './record-examples-lib';

const ROOT = join(import.meta.dirname, '..');
export const REPORTS = join(ROOT, 'evals', 'reports');

type Cases = { parse: ParseCase[]; explain: ExplainCase[] };

/** `count` of the values, evenly spread over the list. */
const spread = <T>(values: readonly T[], count: number): T[] =>
  Array.from(
    { length: count },
    (_, i) => values[Math.floor(((i + 0.5) * values.length) / count)],
  ).filter((value) => value !== undefined);

/** `count` ids, as many from each group as from the others while they last. */
function sampleIds(groups: readonly string[][], count: number): Set<string> {
  const quotas = groups.map(() => 0);
  let left = Math.min(count, groups.flat().length);
  while (left > 0) {
    for (const [i, group] of groups.entries()) {
      const taken = quotas[i] ?? 0;
      if (left === 0 || taken === group.length) continue;
      quotas[i] = taken + 1;
      left -= 1;
    }
  }
  return new Set(groups.flatMap((group, i) => spread(group, quotas[i] ?? 0)));
}

/** The cases that the flags ask for. Explain cases have no tags, so `--tags` leaves them out. */
export function selectCases(
  all: Cases,
  { suite, split, tags, sample }: Pick<EvalOptions, 'suite' | 'split' | 'tags' | 'sample'>,
): Cases {
  const inSplit = <T extends { split: string }>(cases: readonly T[]) =>
    cases.filter((each) => split === 'all' || each.split === split);
  const parse =
    suite === 'explain'
      ? []
      : inSplit(all.parse).filter(
          (each) => tags.length === 0 || each.tags.some((tag) => tags.includes(tag)),
        );
  const explain = suite === 'parse' || tags.length > 0 ? [] : inSplit(all.explain);
  if (sample === null) return { parse, explain };
  // Some of Explain, and of every first tag. A tag's ids start with the language and the dataset.
  const byTag = [explain, ...Map.groupBy(parse, ({ tags: [tag] }) => tag).values()];
  const chosen = sampleIds(
    byTag.map((group) => group.map(({ id }) => id).sort()),
    sample,
  );
  return {
    parse: parse.filter(({ id }) => chosen.has(id)),
    explain: explain.filter(({ id }) => chosen.has(id)),
  };
}

/** Which models each suite asks. Before any report recommends one, the ones the app uses by default. */
export function modelsFor(
  suite: Suite,
  { impl, models }: Pick<EvalOptions, 'impl' | 'models'>,
  last: EvalReport | null,
): ModelId[] {
  const byDefault = aiConfig({}).models[suite === 'parse' ? 'ask' : 'explain'];
  if (impl === 'fake') return [byDefault]; // it answers the same for any
  if (models !== 'recommended') return models;
  const chosen = last?.recommended[suite]?.model;
  return [chosen !== undefined && isModelId(chosen) ? chosen : byDefault];
}

/**
 * Every question to ask, with what it should cost. Each case once on every model, then each again, so that
 * a run that stops at the cap has seen as many cases as it could.
 */
export function planJobs(cases: Cases, options: EvalOptions, last: EvalReport | null): Job[] {
  const usd = (suite: Suite, model: ModelId) =>
    options.impl === 'fake' ? 0 : usdPerQuestion(suite, model, last);
  const parseModels = modelsFor('parse', options, last);
  const explainModels = modelsFor('explain', options, last);
  const once: Job[] = [
    ...cases.parse.flatMap((each) =>
      parseModels.map(
        (model) => ({ suite: 'parse', model, case: each, usd: usd('parse', model) }) as const,
      ),
    ),
    ...cases.explain.flatMap((each) =>
      explainModels.map(
        (model) => ({ suite: 'explain', model, case: each, usd: usd('explain', model) }) as const,
      ),
    ),
  ];
  return Array.from({ length: options.runs }, () => once).flat();
}

/** The last report, or null. One that can't be read stops the run: estimates and models come from it. */
export async function lastReport(folder: string): Promise<EvalReport | null> {
  const file = join(folder, 'latest.json');
  if (!existsSync(file)) return null;
  const read = EvalReportSchema.safeParse(JSON.parse(await readFile(file, 'utf8')));
  if (!read.success) throw new Error(`${file} is no eval report: ${z.prettifyError(read.error)}`);
  return read.data;
}

/**
 * Whether a report takes the place of the last one. A full comparison gives way only to another, so that a run
 * on the dev split doesn't lose what the last sweep recommends; and a real run, only to a real one.
 */
function replaces(next: EvalReport, last: EvalReport | null): boolean {
  if (last === null || isFullComparison(next)) return true;
  return !isFullComparison(last) && (next.impl === 'real' || last.impl === 'fake');
}

/**
 * Writes the report as `<date>-<sha>.json` and `.md`, with a number after it when that day's commit already
 * has one, and as `latest.json` if it may. Returns the files.
 */
export async function writeReport(report: EvalReport, folder: string): Promise<string[]> {
  await mkdir(folder, { recursive: true });
  const base = `${report.createdAt.slice(0, 10)}-${report.sha}`;
  let name = base;
  for (let n = 2; existsSync(join(folder, `${name}.json`)); n++) name = `${base}-${String(n)}`;
  const json = `${JSON.stringify(report, null, 2)}\n`;
  const files = [
    [`${name}.json`, json],
    [`${name}.md`, toMarkdown(report)],
  ];
  const last = await lastReport(folder);
  if (replaces(report, last)) files.push(['latest.json', json]);
  for (const [file = '', text = ''] of files) await writeFile(join(folder, file), text);
  return files.map(([file = '']) => join(folder, file));
}

/** The commit of a checkout, and whether files changed since. Reports don't count: a run writes them itself. */
export function commit(root: string): { sha: string; dirty: boolean } {
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' });
  return {
    sha: git('rev-parse', '--short=7', 'HEAD').trim(),
    dirty: git('status', '--porcelain', '--', '.', ':!evals/reports').trim() !== '',
  };
}

// The merchant search: Postgres's, as the app has it, for the real module; the one in memory for the fake,
// which needs no Docker.
const inMemory: EvalDeps['search'] = (work) =>
  work((dataset, query, limit) => Promise.resolve(searchMerchants(dataset, query, limit)));

const inPostgres: EvalDeps['search'] = async (work) => {
  const database = await startPostgres();
  try {
    await runMigrations(database.url);
    const { db, pool } = createDb(database.url);
    try {
      await seedCatalog(db);
      await work((dataset, query, limit) => findMerchants(pool, dataset, query, limit));
    } finally {
      await pool.end();
    }
  } finally {
    await database.stop();
  }
};

export type EvalDeps = {
  /** The module to ask. Called only once the cost is known to fit. */
  load: (cases: Cases) => AiModule;
  /** Runs `work` with a merchant search. */
  search: (work: (find: FindMerchants) => Promise<void>) => Promise<void>;
  folder: string;
  print: (text: string) => void;
};

const usdText = (amount: number) => `USD ${amount.toFixed(2)}`;

/** Runs the evals. Returns the exit code: the fake has to be right about everything. */
export async function main(options: EvalOptions, deps: Partial<EvalDeps> = {}): Promise<number> {
  const {
    load = (cases: Cases) => (options.impl === 'real' ? moduleToAsk(true) : oracleAi(cases.parse)),
    search = options.impl === 'real' ? inPostgres : inMemory,
    folder = REPORTS,
    print = console.log,
  } = deps;
  const { impl, split, runs, maxUsd } = options;
  const all = { parse: loadParseCases(), explain: loadExplainCases() };
  const cases = selectCases(all, options);
  const last = await lastReport(folder);
  const jobs = planJobs(cases, options, last);
  if (jobs.length === 0) {
    print('No case matches those flags.');
    return 1;
  }

  const expected = jobs.reduce((sum, job) => sum + job.usd, 0);
  const models = [...new Set(jobs.map((job) => job.model))].join(', ');
  print(
    impl === 'fake'
      ? `${String(jobs.length)} questions to the fake, which costs nothing.`
      : `${String(jobs.length)} questions to ${models}: about ${usdText(expected)}, going by ` +
          `${last?.impl === 'real' ? `the report of ${last.createdAt.slice(0, 10)}` : 'typical token counts'}. ` +
          `The cap is ${usdText(maxUsd)}.`,
  );
  if (expected > maxUsd) {
    print('That is over the cap, so nothing was asked. Raise --max-cost, or ask for less.');
    return 1;
  }

  const ai = load(cases);
  // Now, and not once it is over: files may change while it runs.
  const from = { ...commit(ROOT), createdAt: new Date().toISOString() };
  let code = 1;
  // The report is written before the database stops: if that fails, the answers are paid for already.
  await search(async (find) => {
    const { runs: done, complete } = await runJobs({
      ai,
      jobs,
      concurrency: options.concurrency,
      maxUsd,
      find,
    });
    if (done.length === 0) {
      print('Nothing was asked: the first question alone may go over the cap.');
      return;
    }
    const report = buildReport(done, {
      ...from,
      impl,
      aiVersion: ai.version,
      split,
      runs,
      everyCase: options.tags.length === 0 && options.sample === null,
      complete,
    });
    const wrong = [...report.parse, ...report.explain].reduce(
      (sum, { failures }) => sum + failures.length,
      0,
    );
    print(
      impl === 'fake' && wrong === 0
        ? `✓ Every answer is right: ${String(cases.parse.length)} parse and ${String(cases.explain.length)} explain cases.`
        : `\n${toMarkdown(report)}`,
    );
    if (options.write) {
      const files = await writeReport(report, folder);
      print(`Written: ${files.map((file) => relative(ROOT, file)).join(', ')}.`);
    }
    // The fake has to be right about everything; a model, to have been asked everything and to answer.
    const silent = silentModels(report);
    if (impl === 'real' && silent.length > 0) {
      print(
        `${silent.join(', ')} answered nothing: every question ended in an error. Is the key right?`,
      );
    }
    const good = impl === 'fake' ? wrong === 0 : complete && silent.length === 0;
    const missed = options.gate && impl === 'real' ? missedGate(report) : null;
    if (missed !== null) print(missed);
    code = good && missed === null ? 0 : 1;
  });
  return code;
}

/** What the launch gate (plan 9.7) has against a report, or null when it holds. */
function missedGate(report: EvalReport): string | null {
  const gate = launchGate(report);
  if (gate === null) return "This run can't tell whether the launch gate holds.";
  const missed = gate.filter(({ ok }) => !ok);
  if (missed.length === 0) return null;
  const lines = missed.map(({ what, needs, value }) => `✗ ${what}: ${value}, needs ${needs}`);
  return ['The launch gate is missed:', ...lines].join('\n');
}

/** The whole command, from its flags. */
export async function command(args: readonly string[]): Promise<number> {
  let options: EvalOptions;
  try {
    options = readOptions(args, PARSE_TAGS, isStub);
  } catch (error) {
    console.error(`${reasonFor(error)}\n\n${USAGE}`);
    return 1;
  }
  // A GitHub workflow has no such file: its key is in the environment already, and what is set stays.
  if (options.impl === 'real' && existsSync('.env.local')) process.loadEnvFile('.env.local');
  return main(options);
}
