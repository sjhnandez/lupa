import { describe, expect, it } from 'vitest';

import {
  ABORT_MS,
  EXPLAIN_LIMITS,
  PARSE_LIMITS,
  explainProblems,
  parseProblems,
} from '@/ai-contract/checks';
import { AiError } from '@/ai-contract/errors';
import type {
  AiModule,
  CallOptions,
  ExplainEvent,
  ExplainInput,
  ModelId,
  ParseInput,
} from '@/ai-contract/types';
import { defaultSpec } from '@/core/default-spec';
import type { Locale } from '@/core/format';
import { specCatalog, type DatasetId } from '@/data/catalog';
import { catalogContext } from '@/server/catalog-context';

import { answer } from '../helpers/answers';
import { searchMerchants } from '../helpers/merchants';

/**
 * The contract tests (plan 10.1): what any AiModule must do, whatever its answers. `pnpm test:contract`
 * runs them on the fake. The maintainer runs `pnpm test:contract --real` on src/ai/, which calls the API
 * about a dozen times.
 */

const isReal = process.env.AI_CONTRACT === 'real';
const model = (process.env.AI_CONTRACT_MODEL ?? 'claude-sonnet-5-5') as ModelId;
const TODAY = '2026-11-18';

async function load(): Promise<AiModule> {
  if (!isReal) return (await import('@/ai-contract/fake')).createFakeAi({ apiKey: '' });
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error('ANTHROPIC_API_KEY is not set in .env.local.');
  const ai = (await import('@/ai')).createAi({ apiKey });
  if (ai.version.startsWith('fake'))
    throw new Error('The module is still the stub: nothing to test.');
  return ai;
}
const ai = await load();

const options = (signal = new AbortController().signal): CallOptions => ({
  model,
  signal,
  requestId: 'contract-test',
});

/** A parse input, and the searches that the module really makes with it. */
function ask(question: string, datasetId: DatasetId, locale: Locale) {
  const searches: string[] = [];
  const input: ParseInput = {
    question,
    locale,
    context: catalogContext(datasetId, locale, TODAY),
    tools: {
      findMerchants: (query, limit) => {
        searches.push(query);
        return Promise.resolve(searchMerchants(datasetId, query, limit));
      },
    },
  };
  return { input, searches };
}

function explainInput(datasetId: DatasetId, locale: Locale): ExplainInput {
  const spec = defaultSpec(TODAY);
  return { locale, spec, facts: answer(datasetId, TODAY, locale, spec).facts };
}

async function timed<T>(work: Promise<T>): Promise<{ value: T; ms: number }> {
  const start = performance.now();
  const value = await work;
  return { value, ms: performance.now() - start };
}

async function failure(work: Promise<unknown>): Promise<unknown> {
  try {
    await work;
  } catch (error) {
    return error;
  }
  throw new Error('It finished, although its signal fired.');
}

function expectAborted(error: unknown) {
  expect(error).toBeInstanceOf(AiError);
  expect(error).toMatchObject({ code: 'aborted' });
}

async function collect(stream: AsyncIterable<ExplainEvent>): Promise<ExplainEvent[]> {
  const events: ExplainEvent[] = [];
  for await (const event of stream) events.push(event);
  return events;
}

describe(`the AI contract, ${isReal ? `src/ai with ${model}` : 'the fake'}`, () => {
  it('has a version', () => {
    expect(ai.version).toMatch(/\S/);
  });

  describe('parse', () => {
    it.each<[string, string, DatasetId, Locale]>([
      ['a category and a period', 'How much did I spend on restaurants last month?', 'us', 'en'],
      ['the same in Spanish', '¿Cuánto gasté en restaurantes el mes pasado?', 'co', 'es'],
      ['a misspelled merchant', 'How many times did I go to Starbuks this year?', 'us', 'en'],
      ['words that fit several merchants', '¿Cuánto gasté en la panadería?', 'co', 'es'],
      ['something else entirely', 'What is the capital of France?', 'us', 'en'],
    ])('answers %s within the limits', async (_, question, datasetId, locale) => {
      const { input, searches } = ask(question, datasetId, locale);
      const { value, ms } = await timed(ai.parse(input, options()));
      expect(parseProblems(value, specCatalog(datasetId))).toEqual([]);
      expect(ms).toBeLessThan(PARSE_LIMITS.ms);
      // The trace has every search, and only those.
      expect(value.trace.toolCalls.map((call) => call.name)).toEqual(
        searches.map(() => 'findMerchants'),
      );
    });

    it('says what it can not answer', async () => {
      const { input } = ask('Write me a poem about the sea.', 'us', 'en');
      const { result } = await ai.parse(input, options());
      expect(result.kind).toBe('unsupported');
    });

    it('does not start once its signal has fired', async () => {
      const { input } = ask('Spending by category this month', 'us', 'en');
      const { value, ms } = await timed(failure(ai.parse(input, options(AbortSignal.abort()))));
      expectAborted(value);
      expect(ms).toBeLessThan(ABORT_MS);
    });

    it('stops when its signal fires halfway', async () => {
      const question = 'Spending by category this month';
      const { input } = ask(isReal ? question : `#slow ${question}`, 'us', 'en');
      const controller = new AbortController();
      const work = failure(ai.parse(input, options(controller.signal)));
      await new Promise((resolve) => setTimeout(resolve, 200));
      controller.abort();
      const { value, ms } = await timed(work);
      expectAborted(value);
      expect(ms).toBeLessThan(ABORT_MS);
    });
  });

  describe('explain', () => {
    it.each<[DatasetId, Locale]>([
      ['us', 'en'],
      ['co', 'es'],
    ])('streams a short text with only known numbers, %s in %s', async (datasetId, locale) => {
      const input = explainInput(datasetId, locale);
      const { value, ms } = await timed(collect(ai.explain(input, options())));
      expect(explainProblems(value, input)).toEqual([]);
      expect(value.at(-1)).toMatchObject({ type: 'done', verified: true });
      expect(ms).toBeLessThan(EXPLAIN_LIMITS.ms);
    });

    it('does not start once its signal has fired', async () => {
      const stream = ai.explain(explainInput('us', 'en'), options(AbortSignal.abort()));
      expectAborted(await failure(collect(stream)));
    });

    it('stops when its signal fires halfway, without a last event', async () => {
      const controller = new AbortController();
      const events: ExplainEvent[] = [];
      let firedAt = 0;
      const error = await failure(
        (async () => {
          for await (const event of ai.explain(
            explainInput('us', 'en'),
            options(controller.signal),
          )) {
            events.push(event);
            if (firedAt > 0) continue;
            firedAt = performance.now();
            controller.abort();
          }
        })(),
      );
      expectAborted(error);
      expect(performance.now() - firedAt).toBeLessThan(ABORT_MS);
      expect(events.every((event) => event.type === 'delta')).toBe(true);
    });
  });
});
