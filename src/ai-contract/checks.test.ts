import { describe, expect, it } from 'vitest';

import { defaultSpec } from '@/core/default-spec';
import type { QuerySpec } from '@/core/spec';
import { specCatalog } from '@/data/catalog';

import { answer } from '../../test/helpers/answers';

import { countSentences, countWords, explainProblems, parseProblems } from './checks';
import type { ParseResult, Trace } from './types';

const TODAY = '2026-11-18';
const catalog = specCatalog('us');
const spec = defaultSpec(TODAY);
const call: Trace['calls'][number] = {
  model: 'claude-sonnet-5-5',
  inputTokens: 900,
  outputTokens: 60,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  latencyMs: 812.5,
  stopReason: 'end_turn',
};
const trace = (change: Partial<Trace> = {}): Trace => ({
  calls: [call],
  toolCalls: [],
  repairs: 0,
  ...change,
});
const at = (merchant: string): QuerySpec => ({
  ...spec,
  filters: { merchants: { include: [merchant] } },
});

describe('parseProblems', () => {
  const problems = (result: unknown, change: Partial<Trace> = {}) =>
    parseProblems({ result, trace: trace(change) }, catalog);

  it('finds none in a good answer', () => {
    const good: ParseResult[] = [
      { kind: 'query', spec },
      { kind: 'clarify', dimension: 'merchant', options: [at('us_uber'), at('us_uber_eats')] },
      { kind: 'unsupported', reason: 'off_topic' },
    ];
    for (const result of good) expect(problems(result)).toEqual([]);
    expect(problems(good[0], { calls: [call, call, call], repairs: 1 })).toEqual([]);
  });

  it.each<[string, unknown, Partial<Trace>, RegExp]>([
    ['another kind', { kind: 'answer', text: '42' }, {}, /^result\.kind: /],
    ['a key too many', { kind: 'query', spec, note: 'hi' }, {}, /^result: .*note/],
    [
      'a spec that is not one',
      { kind: 'query', spec: { ...spec, v: 2 } },
      {},
      /^result\.spec\.v: /,
    ],
    [
      'a merchant that is not there',
      { kind: 'query', spec: at('us_nobody') },
      {},
      /^spec 1: filters\.merchants\.include\.0: Unknown merchant/,
    ],
    [
      'one option',
      { kind: 'clarify', dimension: 'merchant', options: [spec] },
      {},
      /^result\.options: /,
    ],
    [
      'five options',
      { kind: 'clarify', dimension: 'merchant', options: Array(5).fill(spec) },
      {},
      /^result\.options: /,
    ],
    [
      'the same option twice',
      { kind: 'clarify', dimension: 'merchant', options: [spec, spec] },
      {},
      /^two options are the same$/,
    ],
    ['a reason of its own', { kind: 'unsupported', reason: 'bored' }, {}, /^result\.reason: /],
    ['four calls', { kind: 'query', spec }, { calls: Array(4).fill(call) }, /^4 API calls/],
    ['no call', { kind: 'query', spec }, { calls: [] }, /^the trace has no API call$/],
    ['two repairs', { kind: 'query', spec }, { repairs: 2 }, /^2 repairs/],
    [
      'half a token',
      { kind: 'query', spec },
      { calls: [{ ...call, inputTokens: 0.5 }] },
      /^trace\.calls\.0\.inputTokens: /,
    ],
  ])('finds %s', (_, result, change, problem) => {
    expect(problems(result, change)).toEqual([expect.stringMatching(problem)]);
  });
});

describe('explainProblems', () => {
  const { facts } = answer('us', TODAY, 'en', spec);
  const main = facts.main?.formatted ?? '';
  const text = `You spent ${main} this month.`;
  const delta = { type: 'delta', text: 'You ' };
  const done = { type: 'done', text, verified: true, trace: trace() };
  const problems = (...events: unknown[]) => explainProblems(events, { facts, locale: 'en' });

  it('finds none in a good stream, or in one that admits to be wrong', () => {
    expect(problems(delta, delta, done)).toEqual([]);
    expect(problems(delta, { ...done, text: 'You spent $1.', verified: false })).toEqual([]);
    expect(problems(delta, { ...done, trace: trace({ calls: [call, call] }) })).toEqual([]);
  });

  it.each<[string, unknown[], RegExp]>([
    ['no end', [delta], /^0 done events/],
    ['two ends', [delta, done, done], /^2 done events/],
    ['more after the end', [delta, done, delta], /^events after done$/],
    ['nothing streamed', [done], /^no delta before done$/],
    ['an event of its own', [delta, { type: 'thinking', text: 'hm' }], /^event 2: /],
    ['no text', [delta, { ...done, text: ' ' }], /^the text is empty$/],
    [
      'a wrong number called verified',
      [delta, { ...done, text: 'You spent $1.' }],
      /^verified, with numbers that aren't in the facts: \$1$/,
    ],
    [
      'a right text called unverified',
      [delta, { ...done, verified: false }],
      /^not verified, though every number is in the facts$/,
    ],
    ['three sentences', [delta, { ...done, text: 'So. Much. Money.' }], /^3 sentences/],
    ['too many words', [delta, { ...done, text: 'so '.repeat(61) }], /^61 words/],
    [
      'three calls',
      [delta, { ...done, trace: trace({ calls: [call, call, call] }) }],
      /^3 API calls/,
    ],
  ])('finds %s', (_, events, problem) => {
    expect(problems(...events)).toEqual([expect.stringMatching(problem)]);
  });
});

describe('counting', () => {
  it('does not count punctuation as words', () => {
    expect(countWords('Nov 1 – 17: $3,563.95 — less.')).toBe(5);
    expect(countWords(' ')).toBe(0);
  });

  it('keeps numbers inside their sentence', () => {
    expect(countSentences('Gastaste $ 1.200.000 en mercado. Es menos que antes.', 'es')).toBe(2);
    expect(countSentences('You spent $3,563.95 this month.', 'en')).toBe(1);
    expect(countSentences('', 'en')).toBe(0);
  });

  it('keeps names and abbreviations inside theirs', () => {
    expect(countSentences("You spent most at P. Terry's this month. It was $20.", 'en')).toBe(2);
    expect(countSentences("St. David's Medical Center vs. CVS.", 'en')).toBe(1);
    expect(countSentences('Primero, Dr. Nora. Pagaste $ 20.000.', 'es')).toBe(2);
    const name = 'Walmart.com Inc. Online';
    expect(countSentences(`Most went to ${name}.`, 'en', [name])).toBe(1);
  });
});
