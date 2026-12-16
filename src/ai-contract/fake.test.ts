import { describe, expect, it } from 'vitest';

import { AiError } from './errors';
import { createFakeAi, FAKE_AI_VERSION } from './fake';
import type { CallOptions, ExplainEvent, ExplainInput, ParseInput } from './types';

const ai = createFakeAi({ apiKey: 'unused-by-the-fake' });

const input: ParseInput = {
  question: 'How much did I spend on restaurants last month?',
  locale: 'en',
  context: {},
  tools: { findMerchants: () => Promise.resolve([]) },
};

function options(signal = new AbortController().signal): CallOptions {
  return { model: 'claude-opus-5-5', signal, requestId: 'test' };
}

function abortedSignal(): AbortSignal {
  const controller = new AbortController();
  controller.abort();
  return controller.signal;
}

const FACTS: ExplainInput['facts'] = {
  locale: 'en',
  currency: 'USD',
  question: 'Total spending this month.',
  main: null,
  numbers: [],
  periods: [],
  phrases: [],
  dates: [],
  notes: [],
};

describe('the M0 fake AI module', () => {
  it('reports the fake version, so the registry can refuse it in production', () => {
    expect(ai.version).toBe(FAKE_AI_VERSION);
    expect(ai.version.startsWith('fake')).toBe(true);
  });

  it('answers every question as off topic, with an empty trace', async () => {
    await expect(ai.parse(input, options())).resolves.toEqual({
      result: { kind: 'unsupported', reason: 'off_topic' },
      trace: { calls: [], toolCalls: [], repairs: 0 },
    });
  });

  it('rejects with an aborted AiError when the signal has fired', async () => {
    const result = ai.parse(input, options(abortedSignal()));
    await expect(result).rejects.toBeInstanceOf(AiError);
    await expect(result).rejects.toMatchObject({ code: 'aborted' });
  });

  it('streams exactly one done event from Explain', async () => {
    const events: ExplainEvent[] = [];
    for await (const event of ai.explain(
      {
        locale: 'en',
        spec: { v: 1, filters: {}, view: { kind: 'total', metric: 'sum' } },
        facts: FACTS,
      },
      options(),
    )) {
      events.push(event);
    }
    expect(events.map((e) => e.type)).toEqual(['done']);
  });

  it('stops Explain with an aborted AiError when the signal has fired', async () => {
    const stream = ai.explain(
      {
        locale: 'es',
        spec: { v: 1, filters: {}, view: { kind: 'total', metric: 'sum' } },
        facts: FACTS,
      },
      options(abortedSignal()),
    );
    await expect(stream[Symbol.asyncIterator]().next()).rejects.toMatchObject({ code: 'aborted' });
  });
});
