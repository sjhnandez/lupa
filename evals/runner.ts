import { EXPLAIN_LIMITS, PARSE_LIMITS } from '@/ai-contract/checks';
import { AiError } from '@/ai-contract/errors';
import type { AiModule, ExplainEvent, MerchantMatch, ModelId, Trace } from '@/ai-contract/types';
import { costUsd } from '@/core/pricing';
import type { DatasetId } from '@/data/catalog';
import { catalogContext } from '@/server/catalog-context';
import type { RunError } from '@/server/eval-report';
import { traceIn, untilStopped } from '@/server/live-call';

import { answer } from '../test/helpers/answers';

import type { ExplainCase, ParseCase } from './cases';
import { gradeExplain, mainFigures, type ExplainGrade } from './graders/explain';
import { gradeParse, type ParseGrade } from './graders/parse';

/** Asks the module every case as many times as it was told to, and grades each answer (plan 9.4). */

/** One question to one model. `usd` is what it is expected to cost. */
export type Job = { model: ModelId; usd: number } & (
  { suite: 'parse'; case: ParseCase } | { suite: 'explain'; case: ExplainCase }
);

type Ran = {
  model: ModelId;
  ms: number;
  error: RunError | null;
  /** Undefined when a failure doesn't say what it used. */
  trace: Trace | undefined;
  /** What the trace adds up to; without one, what the question was expected to cost. */
  usd: number;
};
export type ParseRun = Ran & {
  suite: 'parse';
  case: ParseCase;
  grade: ParseGrade;
  /** How many times it searched for a merchant, counted here and not read from the trace. */
  searches: number;
};
export type ExplainRun = Ran & {
  suite: 'explain';
  case: ExplainCase;
  grade: ExplainGrade;
  /** The figures of which the text has to give one, as written. */
  figures: string[];
  firstTextMs: number | null;
};
export type Run = ParseRun | ExplainRun;

export type FindMerchants = (
  dataset: DatasetId,
  query: string,
  limit?: number,
) => Promise<MerchantMatch[]>;

type Settled<T> = { ms: number; value: T | null; error: RunError | null; trace: Trace | undefined };

/** Waits for a module as the routes do: until its time is up, and a little longer for it to stop. */
async function settle<T>(
  work: (signal: AbortSignal) => Promise<T>,
  limitMs: number,
): Promise<Settled<T>> {
  const signal = AbortSignal.timeout(limitMs);
  const since = performance.now();
  const ms = () => performance.now() - since;
  try {
    const value = await untilStopped(work(signal), signal);
    return { ms: ms(), value, error: null, trace: undefined };
  } catch (error) {
    const code = error instanceof AiError ? error.code : 'unexpected';
    return {
      ms: ms(),
      value: null,
      // The only signal here is the time limit's.
      error: code === 'aborted' ? (signal.aborted ? 'timeout' : 'unexpected') : code,
      trace: traceIn(error),
    };
  }
}

const cost = (trace: Trace | undefined, expected: number) =>
  trace ? costUsd(trace.calls) : expected;

async function runParse(
  ai: AiModule,
  { model, case: each, usd }: Extract<Job, { suite: 'parse' }>,
  find: FindMerchants,
): Promise<ParseRun> {
  const { question, locale, dataset, today, id } = each;
  let searches = 0;
  const { ms, value, error, trace } = await settle(
    (signal) =>
      ai.parse(
        {
          question,
          locale,
          context: catalogContext(dataset, locale, today),
          tools: {
            findMerchants: (query, limit) => {
              searches += 1;
              return find(dataset, query, limit);
            },
          },
        },
        { model, signal, requestId: `eval-${id}` },
      ),
    PARSE_LIMITS.ms,
  );
  const used = trace ?? traceIn(value);
  return {
    suite: 'parse',
    case: each,
    model,
    ms,
    error,
    trace: used,
    usd: cost(used, usd),
    searches,
    grade: error
      ? { problems: [{ code: 'error', detail: error }], actual: null, diff: [] }
      : gradeParse(each, value, ms),
  };
}

async function runExplain(
  ai: AiModule,
  { model, case: each, usd }: Extract<Job, { suite: 'explain' }>,
): Promise<ExplainRun> {
  const { locale, dataset, today, spec, id } = each;
  const { facts, result } = answer(dataset, today, locale, spec);
  const figures = mainFigures(spec, facts, result);
  const events: ExplainEvent[] = [];
  let firstTextMs: number | null = null;
  const { ms, error, trace } = await settle(async (signal) => {
    const since = performance.now();
    const options = { model, signal, requestId: `eval-${id}` };
    for await (const event of ai.explain({ locale, spec, facts }, options)) {
      if (event.type === 'delta' && event.text.trim() !== '') {
        firstTextMs ??= performance.now() - since;
      }
      events.push(event);
    }
  }, EXPLAIN_LIMITS.ms);
  const used = trace ?? traceIn(events.find((event) => event.type === 'done'));
  return {
    suite: 'explain',
    case: each,
    model,
    ms,
    error,
    trace: used,
    usd: cost(used, usd),
    figures: figures.map(({ formatted }) => formatted),
    firstTextMs,
    grade: error
      ? { problems: [{ code: 'error', detail: error }], text: null, verified: false }
      : gradeExplain({ locale, facts, figures }, events, ms),
  };
}

export type RunOptions = {
  ai: AiModule;
  jobs: readonly Job[];
  concurrency: number;
  /** Nothing starts that could take the total over this. */
  maxUsd: number;
  find: FindMerchants;
  onRun?: (run: Run) => void;
};

/**
 * Runs the jobs, several at a time and in order. Before each one it adds up what the finished ones cost and
 * what those under way are expected to: if the next might go over the cap, it stops there, and `complete` is
 * false.
 */
export async function runJobs({
  ai,
  jobs,
  concurrency,
  maxUsd,
  find,
  onRun,
}: RunOptions): Promise<{ runs: Run[]; complete: boolean }> {
  const runs: Run[] = [];
  let next = 0;
  let committed = 0;
  let stopped = false;
  const worker = async () => {
    for (;;) {
      const job = jobs[next];
      if (!job || stopped) return;
      // Sums of cents drift by less than this.
      if (committed + job.usd > maxUsd + 1e-9) {
        stopped = true;
        return;
      }
      next += 1;
      committed += job.usd;
      const run = job.suite === 'parse' ? await runParse(ai, job, find) : await runExplain(ai, job);
      committed += run.usd - job.usd;
      runs.push(run);
      onRun?.(run);
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
  return { runs, complete: runs.length === jobs.length };
}
