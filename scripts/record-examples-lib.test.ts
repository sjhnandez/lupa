import { describe, expect, it, vi } from 'vitest';

import { AiError } from '@/ai-contract/errors';
import { createFakeAi } from '@/ai-contract/fake';
import type { AiModule, ParseInput, ParseResult, QuerySpec } from '@/ai-contract/types';
import type { Recording } from '@/server/examples';

import { searchMerchants } from '../test/helpers/merchants';

import { merge, recordExamples, sameAnswers } from './record-examples-lib';

const TODAY = '2026-12-17';
const options = {
  model: 'claude-haiku-5-5',
  today: TODAY,
  find: (...args: Parameters<typeof searchMerchants>) => Promise.resolve(searchMerchants(...args)),
} as const;

/** The fake, except for the questions that `answer` takes, with calls that cost something. */
function moduleThat(answer: (input: ParseInput) => Promise<ParseResult | null>): AiModule {
  const fake = createFakeAi({ apiKey: '' });
  return {
    ...fake,
    parse: async (input, opts) => {
      const { result, trace } = await fake.parse(input, opts);
      const calls = trace.calls.map((call) => ({ ...call, model: opts.model, inputTokens: 1000 }));
      return { result: (await answer(input)) ?? result, trace: { ...trace, calls } };
    },
  };
}

describe('recordExamples', () => {
  it('records what the module answers, and what that cost', async () => {
    const ai = moduleThat(() => Promise.resolve(null));
    const { recordings, failures, usd } = await recordExamples(ai, options);
    expect(failures).toEqual([]);
    expect(recordings).toHaveLength(48);
    expect(recordings[0]).toMatchObject({
      id: 'restaurants-last-month',
      datasetId: 'us',
      locale: 'en',
      question: 'How much did I spend on restaurants last month?',
      recordedOn: TODAY,
      model: 'claude-haiku-5-5',
      aiVersion: ai.version,
      outcome: { trace: { calls: [{ inputTokens: 1000 }] } },
    });
    expect(usd).toBe(0.0048);
  });

  it('leaves out what is wrong, says why, and goes on', async () => {
    const list = (filters: QuerySpec['filters']): ParseResult => ({
      kind: 'query',
      spec: { v: 1, filters, view: { kind: 'list' } },
    });
    const wrong: Record<string, () => Promise<ParseResult>> = {
      'Where do I spend the most?': () =>
        Promise.resolve({ kind: 'unsupported', reason: 'off_topic' }),
      '¿Dónde gasto más?': () => Promise.reject(new AiError('timeout', 'took too long')),
      'Average purchase at Costco': () =>
        Promise.resolve(list({ merchants: { include: ['us_gone'] } })),
      'Refunds in the last 180 days': () => Promise.resolve(list({})),
    };
    const ai = moduleThat(({ question, context }) =>
      context.dataset === 'us' && wrong[question] ? wrong[question]() : Promise.resolve(null),
    );
    const { recordings, failures } = await recordExamples(ai, options);
    expect(recordings).toHaveLength(44);
    expect(failures).toEqual([
      expect.stringMatching(/^us en "Where do I spend the most\?": not a query: .*off_topic/),
      expect.stringMatching(/^us en "Refunds in the last 180 days": another query\./),
      expect.stringMatching(/^us en "Average purchase at Costco": .*us_gone/),
      'us es "¿Dónde gasto más?": took too long',
    ]);
  });

  it('gives the module the merchants of the dataset', async () => {
    const find = vi.fn(options.find);
    const ai = moduleThat(async ({ question, tools }) => {
      if (question.includes('DiDi')) await tools.findMerchants('didi', 3);
      return null;
    });
    await recordExamples(ai, { ...options, find });
    expect(find.mock.calls).toEqual([
      ['co', 'didi', 3],
      ['co', 'didi', 3],
    ]);
  });
});

describe('sameAnswers', () => {
  const spec = (filters: QuerySpec['filters']): QuerySpec => ({
    v: 1,
    filters,
    view: { kind: 'total', metric: 'sum' },
  });
  const coffee = { categories: { include: ['coffee'] } };
  const thisYear = { type: 'relative', unit: 'year', offset: 0 } as const;
  const same = (a: QuerySpec, b: QuerySpec) => sameAnswers(a, b, 'us', TODAY);

  it('allows another way to say the same', () => {
    const asked = spec({ ...coffee, period: { ...thisYear, toDate: true } });
    expect(same(asked, asked)).toBe(true);
    expect(same(asked, spec({ ...coffee, period: thisYear }))).toBe(true);
  });

  it('refuses another question', () => {
    expect(same(spec(coffee), spec({ categories: { include: ['bars'] } }))).toBe(false);
  });

  it('refuses dates that are right only today', () => {
    const fixed = { type: 'range', from: '2026-01-01', to: '2026-12-31' } as const;
    const asked = spec({ ...coffee, period: thisYear });
    expect(same(asked, spec({ ...coffee, period: fixed }))).toBe(false);
  });
});

describe('merge', () => {
  it('renews what was recorded again and keeps the rest', () => {
    const recording = (id: string, model: string) =>
      ({ id, model, datasetId: 'us', locale: 'en' }) as unknown as Recording;
    const merged = merge(
      [recording('refunds', 'old'), recording('all-but-rent', 'old')],
      [recording('where-most', 'new'), recording('refunds', 'new')],
    );
    expect(merged.map(({ id, model }) => [id, model])).toEqual([
      ['all-but-rent', 'old'],
      ['refunds', 'new'],
      ['where-most', 'new'],
    ]);
  });
});
