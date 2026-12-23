import { describe, expect, it } from 'vitest';

import { explainFacts } from '@/ai-contract/fake';
import type { ExplainEvent, Trace } from '@/ai-contract/types';
import type { QuerySpec } from '@/core/spec';

import { answer } from '../../test/helpers/answers';
import { loadExplainCases } from '../cases';

import { ADVICE, adviceIn } from './advice';
import { gradeExplain, hasFigure, languageOf } from './explain';

const trace: Trace = {
  calls: [
    {
      model: 'claude-haiku-5-5',
      inputTokens: 1,
      outputTokens: 1,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      latencyMs: 1,
      stopReason: 'end_turn',
    },
  ],
  toolCalls: [],
  repairs: 0,
};

const spec: QuerySpec = {
  v: 1,
  filters: {
    period: { type: 'relative', unit: 'month', offset: -1 },
    categories: { include: ['restaurants'] },
    direction: 'out',
  },
  view: { kind: 'total', metric: 'sum' },
};
const factsIn = (locale: 'en' | 'es', dataset: 'us' | 'co' = 'us') =>
  answer(dataset, '2026-11-18', locale, spec).facts;
const facts = factsIn('en');
const main = facts.main?.formatted ?? '';

const events = (text: string, verified = true): ExplainEvent[] => [
  { type: 'delta', text },
  { type: 'done', text, verified, trace },
];
const grade = (text: string, { verified = true, ms = 800 } = {}) =>
  gradeExplain({ locale: 'en' }, facts, events(text, verified), ms).problems;

describe('gradeExplain', () => {
  const good = () => `You spent ${main} at restaurants last month.`;

  it('passes a short, true text in the right language', () => {
    expect(main).toMatch(/^\$/);
    expect(grade(good())).toEqual([]);
    const spanish = factsIn('es', 'co');
    const text = `Gastaste ${spanish.main?.formatted ?? ''} en restaurantes el mes pasado.`;
    expect(gradeExplain({ locale: 'es' }, spanish, events(text), 800)).toEqual({
      problems: [],
      text,
      verified: true,
    });
  });

  it('fails a number that is not in the facts, whatever the module says of it', () => {
    const wrong = `${good()} That is $3.21 more than the month before.`;
    expect(grade(wrong).map(({ code }) => code)).toEqual(['contract', 'unverified']);
    expect(grade(wrong, { verified: false })).toEqual([{ code: 'unverified' }]);
  });

  it('fails a text that leaves out the main figure, or rounds it', () => {
    expect(grade('You went to restaurants last month.')).toEqual([{ code: 'main_figure' }]);
    const rounded = facts.main?.rounded ?? '';
    expect(rounded).not.toBe(main);
    expect(grade(`You spent ${rounded} at restaurants last month.`)).toEqual([
      { code: 'main_figure' },
    ]);
  });

  it('fails the other language', () => {
    expect(grade(`Gastaste ${main} en restaurantes el mes pasado.`)).toEqual([
      { code: 'language' },
    ]);
  });

  it('fails advice', () => {
    expect(grade(`${good()} You should cook more.`)).toEqual([
      { code: 'advice', detail: 'you should' },
    ]);
  });

  it('fails three sentences, a slow answer and a stream with no end', () => {
    expect(grade(`${good()} It was the most. It was a lot.`)).toEqual([
      { code: 'contract', detail: '3 sentences; at most 2' },
    ]);
    expect(grade(good(), { ms: 30_001 })).toEqual([{ code: 'slow', detail: '30001 ms' }]);
    expect(gradeExplain({ locale: 'en' }, facts, [{ type: 'delta', text: 'You' }], 1)).toEqual({
      problems: [{ code: 'contract', detail: '0 done events; exactly 1' }],
      text: null,
      verified: false,
    });
  });
});

describe('languageOf', () => {
  it('reads the fake on every explain case as the language of the case', () => {
    for (const { id, dataset, today, locale, spec: asked } of loadExplainCases()) {
      const about = answer(dataset, today, locale, asked).facts;
      expect(languageOf(explainFacts({ locale, spec: asked, facts: about }), about), id).toBe(
        locale,
      );
    }
  });

  it('does not count the names of merchants', () => {
    const named = { ...facts, phrases: ['La Casa de los Tacos y la Salsa', 'last month'] };
    expect(languageOf('You spent $12.00 at La Casa de los Tacos y la Salsa.', named)).toBe('en');
    expect(languageOf('$12.00 last month.', named)).toBe('en');
  });

  it('is null when nothing tells', () => {
    expect(languageOf('$12.00', facts)).toBeNull();
    expect(languageOf('Vous avez beaucoup mangé: $12.00', facts)).toBeNull();
  });
});

describe('hasFigure', () => {
  it('finds a figure as written, with any kind of space', () => {
    expect(hasFigure('Gastaste $ 1.234.500 este mes.', '$\u00a01.234.500')).toBe(true);
    expect(hasFigure('It was 13.', '13')).toBe(true);
  });

  it('does not find it inside another number', () => {
    expect(hasFigure('It was 113.', '13')).toBe(false);
    expect(hasFigure('It was 13.5.', '13')).toBe(false);
    expect(hasFigure('It was 1,013.', '13')).toBe(false);
  });
});

describe('adviceIn', () => {
  it('finds every phrase of the list, with its accents, capitals and apostrophes', () => {
    for (const phrase of ADVICE) expect(adviceIn(`Well, ${phrase} now.`)).toBeDefined();
    expect(adviceIn('Deberías cocinar más.')).toBe('deberias');
    expect(adviceIn("It's a good idea to cook.")).toBe('its a good idea');
  });

  it('leaves alone words that only look like it', () => {
    expect(adviceIn('Your spending was reduced by $20.00, considerably.')).toBeUndefined();
    expect(adviceIn('Gastaste $ 20.000 en Ahorros.')).toBeUndefined();
  });
});
