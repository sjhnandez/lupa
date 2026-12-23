/**
 * Records the module's answers to the example questions (plan 4.7). scripts/record-examples.ts loads this
 * through Vite, so that it can import src/ai/ as the app does.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { format, resolveConfig } from 'prettier';
import { z } from 'zod';

// Not with import() further down: Vite's runner is closed by the time `main` runs.
import { createAi } from '@/ai';
import { PARSE_LIMITS, parseProblems } from '@/ai-contract/checks';
import { createFakeAi } from '@/ai-contract/fake';
import type { AiModule, CreateAi, MerchantMatch, ModelId } from '@/ai-contract/types';
import { canonicalJson } from '@/core/encode';
import { execute } from '@/core/engine';
import { costUsd } from '@/core/pricing';
import type { QuerySpec } from '@/core/spec';
import { DATASET_IDS, queryContext, specCatalog, type DatasetId } from '@/data/catalog';
import { examples, type Example } from '@/data/examples';
import { sharedDb } from '@/db/client';
import { findMerchants } from '@/db/find-merchants';
import { routing } from '@/i18n/routing';
import { catalogContext } from '@/server/catalog-context';
import { RecordingSchema, type Recording } from '@/server/examples';
import { reasonFor } from '@/db/reason';

import { generated } from '../test/helpers/answers';

const DAY_MS = 86_400_000;
const daysAfter = (date: string, days: number) =>
  new Date(Date.parse(date) + days * DAY_MS).toISOString().slice(0, 10);

/**
 * Whether two queries show the same on `today` and later on. A module may write "this year" in another way
 * and be right, but as fixed dates it would be right only today.
 */
export function sameAnswers(
  a: QuerySpec,
  b: QuerySpec,
  datasetId: DatasetId,
  today: string,
): boolean {
  if (canonicalJson(a) === canonicalJson(b)) return true;
  return [0, 40, 200].every((days) => {
    const date = daysAfter(today, days);
    const [one, other] = [a, b].map((spec) =>
      canonicalJson(execute(spec, queryContext(datasetId, date, 'en'), generated(datasetId, date))),
    );
    return one === other;
  });
}

type Options = {
  model: ModelId;
  today: string;
  find: (datasetId: DatasetId, query: string, limit?: number) => Promise<MerchantMatch[]>;
};

async function record(ai: AiModule, example: Example, options: Options): Promise<Recording> {
  const { id, datasetId, locale, question, spec: expected } = example;
  const { model, today, find } = options;
  const outcome = await ai.parse(
    {
      question,
      locale,
      context: catalogContext(datasetId, locale, today),
      tools: { findMerchants: (query, limit) => find(datasetId, query, limit) },
    },
    {
      model,
      signal: AbortSignal.timeout(PARSE_LIMITS.ms),
      requestId: `record-${datasetId}-${locale}-${id}`,
    },
  );
  const problems = parseProblems(outcome, specCatalog(datasetId));
  if (problems.length > 0) throw new Error(problems.join('; '));
  const { result } = outcome;
  if (result.kind !== 'query') throw new Error(`not a query: ${JSON.stringify(result)}`);
  if (!sameAnswers(result.spec, expected, datasetId, today)) {
    throw new Error(
      `another query.\n    expected ${canonicalJson(expected)}\n    got      ${canonicalJson(result.spec)}`,
    );
  }
  const aiVersion = ai.version;
  return {
    id,
    datasetId,
    locale,
    question,
    expected,
    recordedOn: today,
    model,
    aiVersion,
    outcome,
  };
}

export type Recorded = { recordings: Recording[]; failures: string[]; usd: number };

/** Asks every example once, one after the other. A wrong answer isn't recorded: it goes to `failures`. */
export async function recordExamples(ai: AiModule, options: Options): Promise<Recorded> {
  const recordings: Recording[] = [];
  const failures: string[] = [];
  for (const datasetId of DATASET_IDS) {
    for (const locale of routing.locales) {
      for (const example of examples(datasetId, locale, options.today)) {
        try {
          recordings.push(await record(ai, example, options));
        } catch (error) {
          failures.push(`${datasetId} ${locale} "${example.question}": ${reasonFor(error)}`);
        }
      }
    }
  }
  const calls = recordings.flatMap(({ outcome }) => outcome.trace.calls);
  return { recordings, failures, usd: costUsd(calls) };
}

/** The new recordings, and the old ones of the examples that failed this time. */
export function merge(previous: readonly Recording[], next: readonly Recording[]): Recording[] {
  const name = ({ datasetId, locale, id }: Recording) => `${datasetId} ${locale} ${id}`;
  const renewed = new Set(next.map(name));
  return [...next, ...previous.filter((recording) => !renewed.has(name(recording)))].sort((a, b) =>
    name(a) < name(b) ? -1 : 1,
  );
}

const wrapsFake = ({ version }: AiModule) => version.startsWith('fake');

/** Whether the maintainer's module is still the stub, which wraps the fake. Making one calls nothing. */
export const isStub = (create: CreateAi = createAi): boolean =>
  wrapsFake(create({ apiKey: 'none' }));

/** The fake, or the maintainer's module with its key. */
export function moduleToAsk(
  real: boolean,
  apiKey = process.env.ANTHROPIC_API_KEY,
  create: CreateAi = createAi,
): AiModule {
  if (!real) return createFakeAi({ apiKey: '' });
  if (!apiKey) throw new Error('ANTHROPIC_API_KEY is not set in .env.local.');
  const ai = create({ apiKey });
  if (wrapsFake(ai)) throw new Error('The module is still the stub.');
  return ai;
}

/** Puts the new recordings in the file, formatted as the repository's other files. */
export async function save(recordings: readonly Recording[], file: string): Promise<void> {
  const previous = z.array(RecordingSchema).parse(JSON.parse(await readFile(file, 'utf8')));
  const style = await resolveConfig(FILE);
  const text = JSON.stringify(merge(previous, recordings));
  await writeFile(file, await format(text, { ...style, parser: 'json' }));
}

const FILE = join(import.meta.dirname, '..', 'data', 'examples', 'recordings.json');

/** The whole command. Only real answers are written. Returns the exit code. */
export async function main({ real, model }: { real: boolean; model: ModelId }): Promise<number> {
  const ai = moduleToAsk(real);
  const pool = sharedDb().$client;
  try {
    const { recordings, failures, usd } = await recordExamples(ai, {
      model,
      today: new Date().toISOString().slice(0, 10),
      find: (datasetId, query, limit) => findMerchants(pool, datasetId, query, limit),
    });
    for (const failure of failures) console.error(`✗ ${failure}`);
    console.log(
      `${String(recordings.length)} of ${String(recordings.length + failures.length)} right.`,
    );
    if (real) {
      await save(recordings, FILE);
      console.log(`They cost USD ${usd.toFixed(4)} and are in data/examples/recordings.json.`);
    } else console.log('The fake answered, so nothing was written. --real records.');
    return failures.length > 0 ? 1 : 0;
  } finally {
    await pool.end();
  }
}
