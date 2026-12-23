import { describe, expect, it } from 'vitest';

import type { ParseResult, Trace } from '@/ai-contract/types';
import type { QuerySpec } from '@/core/spec';
import type { Expectation } from '@/server/eval-report';

import type { ParseCase } from '../cases';

import { gradeParse } from './parse';

const call = {
  model: 'claude-haiku-5-5',
  inputTokens: 1,
  outputTokens: 1,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  latencyMs: 1,
  stopReason: 'end_turn',
};
const trace = (calls = 1, repairs = 0): Trace => ({
  calls: Array.from({ length: calls }, () => call),
  toolCalls: [],
  repairs,
});

const total = (merchant: string, offset = -1): QuerySpec => ({
  v: 1,
  filters: {
    period: { type: 'relative', unit: 'month', offset },
    merchants: { include: [merchant] },
    direction: 'out',
  },
  view: { kind: 'total', metric: 'sum' },
});

const asked = (expect: Expectation): ParseCase => ({
  id: 'en-us-a-case',
  split: 'dev',
  tags: ['filter-basic'],
  locale: 'en',
  dataset: 'us',
  today: '2026-11-18',
  question: 'A question',
  expect,
  why: 'Only the grader looks at this one.',
});
const grade = (expect: Expectation, result: ParseResult, used = trace(), ms = 900) =>
  gradeParse(asked(expect), { result, trace: used }, ms);

describe('gradeParse', () => {
  const query: Expectation = { kind: 'query', spec: total('us_heb') };

  it('passes the right query, and says how a wrong one differs', () => {
    expect(grade(query, { kind: 'query', spec: total('us_heb') }).problems).toEqual([]);
    const { problems, diff, actual } = grade(query, { kind: 'query', spec: total('us_heb', -2) });
    expect(problems).toEqual([{ code: 'result' }]);
    expect(diff).toEqual([
      { field: 'period', expected: '2026-10-01 – 2026-10-31', actual: '2026-09-01 – 2026-09-30' },
    ]);
    expect(actual).toEqual({ kind: 'query', spec: total('us_heb', -2) });
  });

  it('fails another kind of answer', () => {
    const off: ParseResult = { kind: 'unsupported', reason: 'off_topic' };
    expect(grade(query, off).problems).toEqual([{ code: 'kind' }]);
    expect(
      grade(
        { kind: 'unsupported', reasons: ['off_topic'] },
        { kind: 'query', spec: total('us_heb') },
      ).problems,
    ).toEqual([{ code: 'kind' }]);
  });

  it('takes any of the reasons a case allows, and no other', () => {
    const expected: Expectation = { kind: 'unsupported', reasons: ['unsafe', 'off_topic'] };
    const said = (reason: 'off_topic' | 'unsafe' | 'unavailable_data') =>
      grade(expected, { kind: 'unsupported', reason }).problems;
    expect(said('off_topic')).toEqual([]);
    expect(said('unsafe')).toEqual([]);
    expect(said('unavailable_data')).toEqual([{ code: 'reason' }]);
  });

  describe('for a question that has to be asked back', () => {
    const expected: Expectation = {
      kind: 'clarify',
      dimension: 'merchant',
      acceptable: total('us_uber'),
    };
    const options = [total('us_uber_eats'), total('us_uber')];

    it('wants the dimension and an option that answers like the acceptable one', () => {
      expect(grade(expected, { kind: 'clarify', dimension: 'merchant', options }).problems).toEqual(
        [],
      );
      expect(grade(expected, { kind: 'clarify', dimension: 'period', options }).problems).toEqual([
        { code: 'dimension' },
      ]);
      const others = [total('us_uber_eats'), total('us_heb')];
      expect(
        grade(expected, { kind: 'clarify', dimension: 'merchant', options: others }).problems,
      ).toEqual([{ code: 'options' }]);
    });

    it('takes any options when the case names none', () => {
      const open: Expectation = { kind: 'clarify', dimension: 'merchant' };
      const others = [total('us_uber_eats'), total('us_heb')];
      expect(
        grade(open, { kind: 'clarify', dimension: 'merchant', options: others }).problems,
      ).toEqual([]);
    });

    it('wants 2 to 4 options, all of them valid', () => {
      const one = grade(expected, {
        kind: 'clarify',
        dimension: 'merchant',
        options: [total('us_uber')],
      });
      expect(one.problems).toEqual([
        { code: 'contract', detail: expect.stringContaining('options') as string },
      ]);
      const unknown = grade(expected, {
        kind: 'clarify',
        dimension: 'merchant',
        options: [total('us_uber'), total('us_nowhere')],
      });
      expect(unknown.problems).toEqual([
        { code: 'contract', detail: expect.stringContaining('us_nowhere') as string },
      ]);
    });
  });

  it('fails a right answer that broke a limit', () => {
    const right: ParseResult = { kind: 'query', spec: total('us_heb') };
    expect(grade(query, right, trace(3, 1)).problems).toEqual([]);
    expect(grade(query, right, trace(4)).problems).toEqual([
      { code: 'contract', detail: '4 API calls; at most 3' },
    ]);
    expect(grade(query, right, trace(1, 2)).problems).toEqual([
      { code: 'contract', detail: '2 repairs; at most 1' },
    ]);
    expect(grade(query, right, trace(), 15_001).problems).toEqual([
      { code: 'slow', detail: '15001 ms' },
    ]);
  });

  it('fails a query that names what does not exist, without running it', () => {
    const { problems, diff } = grade(query, { kind: 'query', spec: total('us_nowhere') });
    expect(problems).toEqual([
      { code: 'contract', detail: expect.stringContaining('us_nowhere') as string },
    ]);
    expect(diff).toEqual([]);
  });

  it('fails what is no answer at all', () => {
    for (const outcome of [undefined, null, 'SELECT 1', { result: { kind: 'query' } }]) {
      const { problems, actual } = gradeParse(asked(query), outcome, 1);
      expect(problems.length).toBeGreaterThan(0);
      expect(problems.every(({ code }) => code === 'contract')).toBe(true);
      expect(actual).toBeNull();
    }
  });
});
