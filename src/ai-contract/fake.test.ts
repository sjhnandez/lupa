import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { defaultSpec } from '@/core/default-spec';
import { checkNumbers } from '@/core/numbers';
import { DATASET_IDS, specCatalog, type DatasetId } from '@/data/catalog';
import { examples } from '@/data/examples';
import { catalogContext } from '@/server/catalog-context';

import { answer } from '../../test/helpers/answers';

import { explainProblems, parseProblems } from './checks';
import {
  createFakeAi,
  explainFacts,
  FAKE_AI_VERSION,
  SLOW_MS,
  WORD_MS,
  type FakeOptions,
} from './fake';
import type { CallOptions, CreateAi, ExplainEvent, ExplainInput, Locale } from './types';

const TODAY = '2026-11-18';
const opts: CallOptions = {
  model: 'claude-opus-5-5',
  signal: new AbortController().signal,
  requestId: 'test',
};

async function ask(
  question: string,
  datasetId: DatasetId = 'us',
  locale: Locale = 'en',
  options: FakeOptions = {},
) {
  const context = catalogContext(datasetId, locale, TODAY);
  const tools = { findMerchants: () => Promise.resolve([]) };
  const work = createFakeAi({ apiKey: '' }, options).parse(
    { question, locale, context, tools },
    opts,
  );
  // So that a rejection isn't reported before the test looks at it.
  work.catch(() => undefined);
  await vi.advanceTimersByTimeAsync(SLOW_MS);
  return work;
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('the fake AI', () => {
  it('can stand in for the real module, and says that it is a fake', () => {
    const create: CreateAi = createFakeAi;
    expect(create({ apiKey: '' }).version).toBe(FAKE_AI_VERSION);
    expect(FAKE_AI_VERSION).toMatch(/^fake/);
  });

  it('knows every example, however it is typed and whatever the interface language', async () => {
    for (const datasetId of DATASET_IDS) {
      for (const language of ['en', 'es'] as const) {
        for (const { question, spec } of examples(datasetId, language, TODAY)) {
          const typed = ` ${question.toUpperCase().replace(/[¿?]/g, '')}!`;
          const { result } = await ask(typed, datasetId, 'en');
          expect(result, question).toEqual({ kind: 'query', spec });
        }
      }
    }
  });

  it('answers from the oracle it is given first', async () => {
    const result = { kind: 'unsupported', reason: 'unsafe' } as const;
    const oracle = vi.fn(() => result);
    expect((await ask('Coffee this month', 'us', 'en', { oracle })).result).toEqual(result);
    expect(oracle).toHaveBeenCalledOnce();
  });

  it('guesses, and otherwise finds it off topic', async () => {
    expect((await ask('Pharmacy this week')).result).toMatchObject({
      kind: 'query',
      spec: { filters: { categories: { include: ['pharmacy'] } } },
    });
    expect((await ask('Tell me a joke')).result).toEqual({
      kind: 'unsupported',
      reason: 'off_topic',
    });
  });

  it.each([
    ['#busy', 'overloaded'],
    ['#timeout', 'timeout'],
    ['#refused', 'refused'],
    ['#invalid', 'invalid_output'],
  ])('%s fails with %s', async (question, code) => {
    await expect(ask(question)).rejects.toMatchObject({
      name: 'AiError',
      code,
      // So that the budget doesn't count what the fake never spent.
      trace: { calls: [{ model: 'fake', inputTokens: 0 }] },
    });
    await expect(ask(`${question} Coffee this month`)).rejects.toMatchObject({ code });
  });

  it('#off is off topic, whatever follows', async () => {
    expect((await ask('#off Coffee this month')).result).toEqual({
      kind: 'unsupported',
      reason: 'off_topic',
    });
  });

  it.each(DATASET_IDS)('#clarify asks which merchant, with valid options, %s', async (id) => {
    const outcome = await ask('#clarify', id);
    expect(outcome.result).toMatchObject({ kind: 'clarify', dimension: 'merchant' });
    expect(parseProblems(outcome, specCatalog(id))).toEqual([]);
  });

  it('#slow takes three seconds and then answers the rest', async () => {
    const controller = new AbortController();
    const context = catalogContext('us', 'en', TODAY);
    const done = vi.fn();
    const work = createFakeAi({ apiKey: '' }).parse(
      {
        question: '#slow Coffee this month',
        locale: 'en',
        context,
        tools: { findMerchants: () => Promise.resolve([]) },
      },
      { ...opts, signal: controller.signal },
    );
    void work.then(done);
    await vi.advanceTimersByTimeAsync(SLOW_MS - 1);
    expect(done).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect((await work).result).toMatchObject({ kind: 'query' });
  });

  it('costs nothing', async () => {
    const { trace } = await ask('Coffee this month');
    expect(trace.calls).toHaveLength(1);
    expect(trace.calls[0]).toMatchObject({
      model: 'fake',
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
    });
  });
});

describe("the fake's Explain", () => {
  const inputFor = (datasetId: DatasetId, locale: Locale): ExplainInput => {
    const spec = defaultSpec(TODAY);
    return { locale, spec, facts: answer(datasetId, TODAY, locale, spec).facts };
  };

  it('streams its words 30 ms apart, and then the whole text', async () => {
    const input = inputFor('us', 'en');
    const events: ExplainEvent[] = [];
    const work = (async () => {
      for await (const event of createFakeAi({ apiKey: '' }).explain(input, opts)) {
        events.push(event);
      }
    })();
    await vi.advanceTimersByTimeAsync(WORD_MS * 3);
    expect(events).toHaveLength(3);
    await vi.runAllTimersAsync();
    await work;
    const text = explainFacts(input);
    expect(events.map((event) => (event.type === 'delta' ? event.text : '')).join('')).toBe(text);
    expect(events.at(-1)).toMatchObject({ type: 'done', text, verified: true });
    expect(explainProblems(events, input)).toEqual([]);
  });

  it('writes as slowly as it is told to', async () => {
    const events: ExplainEvent[] = [];
    const work = (async () => {
      const fake = createFakeAi({ apiKey: '' }, { wordMs: 200 });
      for await (const event of fake.explain(inputFor('us', 'en'), opts)) events.push(event);
    })();
    await vi.advanceTimersByTimeAsync(399);
    expect(events).toHaveLength(1);
    await vi.runAllTimersAsync();
    await work;
  });

  it('stops even when its signal fires at the last word', async () => {
    const input = inputFor('us', 'en');
    const words = explainFacts(input).split(' ').length;
    const controller = new AbortController();
    const events: ExplainEvent[] = [];
    const work = (async () => {
      const stream = createFakeAi({ apiKey: '' }).explain(input, {
        ...opts,
        signal: controller.signal,
      });
      for await (const event of stream) {
        events.push(event);
        if (events.length === words) controller.abort();
      }
    })();
    const stopped = expect(work).rejects.toMatchObject({
      code: 'aborted',
      trace: { calls: [{ model: 'fake' }] },
    });
    await vi.runAllTimersAsync();
    await stopped;
    expect(events.every((event) => event.type === 'delta')).toBe(true);
  });

  it('only uses numbers from the facts, for every example', () => {
    for (const datasetId of DATASET_IDS) {
      for (const locale of ['en', 'es'] as const) {
        for (const { spec, question } of examples(datasetId, locale, TODAY)) {
          const { facts } = answer(datasetId, TODAY, locale, spec);
          const text = explainFacts({ locale, spec, facts });
          expect(checkNumbers(text, facts).unknown, `${question}\n${text}`).toEqual([]);
          if (facts.main) expect(text).toContain(facts.main.formatted);
        }
      }
    }
  });

  it('says when there is nothing to sum up', () => {
    const spec = defaultSpec(TODAY);
    const facts = { ...inputFor('us', 'en').facts, main: null, numbers: [] };
    expect(explainFacts({ locale: 'en', spec, facts })).toBe('There is no data to sum up.');
    expect(explainFacts({ locale: 'es', spec, facts })).toBe('No hay datos que resumir.');
  });
});
