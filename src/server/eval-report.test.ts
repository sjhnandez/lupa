import { describe, expect, it } from 'vitest';

import { comparison } from '../../test/helpers/eval-report';

import { EvalReportSchema, ExpectationSchema, passEvery, passRate } from './eval-report';

const accepts = (change: object) =>
  EvalReportSchema.safeParse({ ...comparison, ...change }).success;

describe('EvalReportSchema', () => {
  it('names a commit by 7 to 40 hexadecimal digits, and nothing around them', () => {
    expect(accepts({ sha: '0123abc' })).toBe(true);
    expect(accepts({ sha: 'a'.repeat(40) })).toBe(true);
    for (const sha of ['0123ab', 'a'.repeat(41), 'v0123abc', '0123abc-dirty', '0123ABC'])
      expect(accepts({ sha }), sha).toBe(false);
  });

  it('says what was wrong with each case that failed, as many things as there were', () => {
    const [model] = comparison.parse;
    const withProblems = (problems: object[]) =>
      accepts({
        parse: [{ ...model, failures: model?.failures.map((each) => ({ ...each, problems })) }],
      });
    expect(model?.failures.length).toBeGreaterThan(0);
    expect(withProblems([{ code: 'result' }, { code: 'kind' }])).toBe(true);
    expect(withProblems([])).toBe(false);
  });

  it('takes any number of reasons that will do, but not none', () => {
    const accepted = (reasons: string[]) =>
      ExpectationSchema.safeParse({ kind: 'unsupported', reasons }).success;
    expect(accepted(['unsafe', 'off_topic'])).toBe(true);
    expect(accepted([])).toBe(false);
  });
});

describe('scores', () => {
  // Four cases, five times each.
  const score = { cases: 4, passedCases: 1, runs: 20, passedRuns: 15 };

  it('are over runs, and over cases that passed every time', () => {
    expect(passRate(score)).toBe(0.75);
    expect(passEvery(score)).toBe(0.25);
  });
});
