import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { Facts, ParseOutcome, QuerySpec } from '@/ai-contract/types';
import { specCatalog } from '@/data/catalog';
import type { Db } from '@/db/client';

import { answer } from '../../test/helpers/answers';

const mocks = vi.hoisted(() => ({ readAiCache: vi.fn(), writeAiCache: vi.fn() }));
vi.mock('@/db/ai-cache', () => mocks);

const {
  askCacheKey,
  cachedExplanation,
  cachedOutcome,
  cacheExplanation,
  cacheOutcome,
  explainCacheKey,
} = await import('./ai-cache');

const spec: QuerySpec = {
  v: 1,
  filters: { direction: 'out' },
  view: { kind: 'total', metric: 'sum' },
};

describe('askCacheKey', () => {
  const asked = {
    aiVersion: '1',
    model: 'claude-opus-5-5',
    locale: 'en',
    datasetId: 'us',
    today: '2026-12-17',
    question: 'How much on coffee?',
  } as const;

  it('is the same for the same question, however it is typed', () => {
    expect(askCacheKey(asked)).toMatch(/^[0-9a-f]{64}$/);
    expect(askCacheKey({ ...asked, question: '  how  much on COFFEE' })).toBe(askCacheKey(asked));
  });

  it('tells questions apart by an emoji', () => {
    const about = (food: string) => askCacheKey({ ...asked, question: `How much on ${food}?` });
    expect(about('🍕')).not.toBe(about('☕'));
  });

  it('is another when anything else differs', () => {
    const others = [
      { aiVersion: '2' },
      { model: 'claude-haiku-5-5' },
      { locale: 'es' },
      { datasetId: 'co' },
      { today: '2026-12-18' },
      { question: 'How much on tea?' },
    ] as const;
    const keys = [asked, ...others.map((other) => ({ ...asked, ...other }))].map(askCacheKey);
    expect(new Set(keys).size).toBe(7);
  });
});

describe('explainCacheKey', () => {
  const facts = (today: string): Facts => answer('us', today, 'en', spec).facts;
  const asked = {
    aiVersion: '1',
    model: 'claude-opus-5-5',
    locale: 'en',
    spec,
    facts: facts('2026-12-17'),
  } as const;

  it('is the same for the same query and facts, whatever the order of their keys', () => {
    const { filters, view, v } = spec;
    const entries = Object.entries(asked.facts).reverse();
    const reordered = { spec: { view, v, filters }, facts: Object.fromEntries(entries) as Facts };
    expect(explainCacheKey({ ...asked, ...reordered })).toBe(explainCacheKey(asked));
  });

  it('is another when anything differs, such as the day', () => {
    const others = [
      { aiVersion: '2' },
      { model: 'claude-haiku-5-5' },
      { locale: 'es' },
      { spec: { ...spec, filters: {} } },
      { facts: facts('2026-12-18') },
    ] as const;
    const keys = [asked, ...others.map((other) => ({ ...asked, ...other }))].map(explainCacheKey);
    expect(new Set(keys).size).toBe(6);
  });
});

describe('what is stored', () => {
  const db = { the: 'database' } as unknown as Db;
  const now = new Date('2026-12-17T12:00:00Z');
  const trace = { calls: [], toolCalls: [], repairs: 0 };
  const outcome: ParseOutcome = { result: { kind: 'query', spec }, trace };
  const explanation = { text: 'You spent $5.', verified: true, trace } as const;
  beforeEach(() => {
    mocks.readAiCache.mockReset().mockResolvedValue(null);
    mocks.writeAiCache.mockReset().mockResolvedValue(undefined);
  });

  it('goes in under its route', async () => {
    await cacheOutcome(db, 'key-1', outcome, now);
    const first = { key: 'key-1', route: 'ask', payload: outcome };
    expect(mocks.writeAiCache).toHaveBeenLastCalledWith(db, first, now);
    await cacheExplanation(db, 'key-2', explanation, now);
    const second = { key: 'key-2', route: 'explain', payload: explanation };
    expect(mocks.writeAiCache).toHaveBeenLastCalledWith(db, second, now);
  });

  it('comes back out when it is still right', async () => {
    mocks.readAiCache.mockResolvedValueOnce(outcome).mockResolvedValueOnce(explanation);
    expect(await cachedOutcome(db, 'key-1', specCatalog('us'), now)).toEqual(outcome);
    expect(mocks.readAiCache).toHaveBeenLastCalledWith(db, 'key-1', now);
    expect(await cachedExplanation(db, 'key-2', now)).toEqual(explanation);
    expect(mocks.readAiCache).toHaveBeenLastCalledWith(db, 'key-2', now);
  });

  it.each([null, { error: 'timeout' }, { ...outcome, extra: 1 }])(
    'counts as nothing when it is no outcome (%#)',
    async (payload) => {
      mocks.readAiCache.mockResolvedValue(payload);
      expect(await cachedOutcome(db, 'key-1', specCatalog('us'), now)).toBeNull();
    },
  );

  it.each([null, { ...explanation, verified: false }, { ...explanation, text: '' }])(
    'counts as nothing when it is no verified explanation (%#)',
    async (payload) => {
      mocks.readAiCache.mockResolvedValue(payload);
      expect(await cachedExplanation(db, 'key-2', now)).toBeNull();
    },
  );
});
