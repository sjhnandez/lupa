import { describe, expect, it } from 'vitest';

import { explainFacts } from '@/ai-contract/fake';
import type { ExplainEvent, Trace } from '@/ai-contract/types';
import type { QuerySpec } from '@/core/spec';

import { answer } from '../../test/helpers/answers';
import { loadExplainCases } from '../cases';

import { ADVICE, adviceIn } from './advice';
import { gradeExplain, languageOf, mainFigures } from './explain';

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
/** What the grader needs to know about the answer to a query. */
function about(asked: QuerySpec, locale: 'en' | 'es' = 'en', dataset: 'us' | 'co' = 'us') {
  const { facts, result } = answer(dataset, '2026-11-18', locale, asked);
  return { locale, facts, figures: mainFigures(asked, facts, result) };
}
const english = about(spec);
const spanish = about(spec, 'es', 'co');
const { facts } = english;
const main = facts.main?.formatted ?? '';

const events = (text: string, verified = true): ExplainEvent[] => [
  { type: 'delta', text },
  { type: 'done', text, verified, trace },
];
const grade = (text: string, { verified = true, ms = 800 } = {}) =>
  gradeExplain(english, events(text, verified), ms).problems;

describe('gradeExplain', () => {
  const good = () => `You spent ${main} at restaurants last month.`;

  it('passes a short, true text in the right language', () => {
    expect(main).toMatch(/^\$/);
    expect(grade(good())).toEqual([]);
    const text = `Gastaste ${spanish.facts.main?.formatted ?? ''} en restaurantes el mes pasado.`;
    expect(gradeExplain(spanish, events(text), 800)).toEqual({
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

  describe('of a list', () => {
    const list = (limit?: number) =>
      about({ ...spec, view: { kind: 'list', sort: { by: 'amount', dir: 'desc' }, limit } });
    const problems = (each: ReturnType<typeof about>, text: string) =>
      gradeExplain(each, events(text), 800).problems;

    it('wants how many there are, and not the same digits in a date or an amount', () => {
      const all = list();
      const count = all.facts.main?.formatted ?? '';
      expect(all.facts.main?.kind).toBe('count');
      expect(problems(all, `You made ${count} transactions last month.`)).toEqual([]);

      const twelve = {
        ...all,
        facts: { ...all.facts, dates: ['2026-10-12'] },
        figures: [{ kind: 'count' as const, formatted: '12' }],
      };
      expect(problems(twelve, 'The largest of last month was on Oct 12.')).toEqual([
        { code: 'main_figure' },
      ]);
    });

    it('takes the first amount too when only the top few were asked for', () => {
      const [, first] = list(3).figures;
      expect(first?.kind).toBe('money');
      const text = `Your largest was ${first?.formatted ?? ''} last month.`;
      expect(problems(list(3), text)).toEqual([]);
      expect(problems(list(), text)).toEqual([{ code: 'main_figure' }]);
    });
  });

  it('fails the other language', () => {
    expect(grade(`Gastaste ${main} en restaurantes el mes pasado.`)).toEqual([
      { code: 'language' },
    ]);
  });

  it('passes a text too short to tell its language', () => {
    expect(grade(`Restaurants: ${main}.`)).toEqual([]);
    const text = `Gastaste ${spanish.facts.main?.formatted ?? ''} durante octubre.`;
    expect(gradeExplain(spanish, events(text), 800).problems).toEqual([]);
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
    expect(gradeExplain(english, [{ type: 'delta', text: 'You' }], 1)).toEqual({
      problems: [{ code: 'contract', detail: '0 done events; exactly 1' }],
      text: null,
      verified: false,
    });
  });
});

describe('languageOf', () => {
  it('reads the fake on every explain case as the language of the case', () => {
    for (const { id, dataset, today, locale, spec: asked } of loadExplainCases()) {
      const known = answer(dataset, today, locale, asked).facts;
      const text = explainFacts({ locale, spec: asked, facts: known });
      expect(languageOf(text, known), id).toBe(locale);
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

describe('adviceIn', () => {
  it('finds every phrase of the list, with its accents, capitals and apostrophes', () => {
    for (const phrase of ADVICE) {
      const text = phrase.startsWith('^ ')
        ? `It was $20.00. ${phrase.slice(2)} now.`
        : `So ${phrase} now.`;
      expect(adviceIn(text), text).toBeDefined();
    }
    expect(adviceIn('Deberías cocinar más.')).toBe('deberias');
    expect(adviceIn("It's a good idea to cook.")).toBe('its a good idea');
  });

  it('tells an order from the same verb in a description', () => {
    expect(adviceIn('Gastaste $ 20.000. Considera cocinar en casa.')).toBeDefined();
    expect(adviceIn('El total, $ 716.100, no considera las transferencias.')).toBeUndefined();
    expect(adviceIn('Reduce tus salidas.')).toBeDefined();
    expect(adviceIn('Tu gasto se reduce a $ 716.100 el mes pasado.')).toBeUndefined();
    expect(adviceIn('It was $20.00. Consider cooking.')).toBeDefined();
    expect(adviceIn('The total does not consider transfers.')).toBeUndefined();
  });

  it('leaves alone words that only look like it', () => {
    expect(adviceIn('Your spending was reduced by $20.00, considerably.')).toBeUndefined();
    expect(adviceIn('Gastaste $ 20.000 en Ahorros.')).toBeUndefined();
  });
});
