import { describe, expect, it } from 'vitest';

import type { AiModule, ParseResult } from '@/ai-contract/types';
import { canonicalJson } from '@/core/encode';
import { must } from '@/core/must';

import { searchMerchants } from '../test/helpers/merchants';

import { loadExplainCases, loadParseCases, type ParseCase } from './cases';
import { MUTANTS } from './mutants';
import { oracleAi, rightAnswer } from './oracle';
import { buildReport } from './report';
import { runJobs, type Job } from './runner';

const parse = loadParseCases();
const explain = loadExplainCases();
const model = 'claude-haiku-5-5';

/** The whole eval on a module: asked, graded and reported, as pnpm eval does it. */
async function evaluate(ai: AiModule) {
  const jobs: Job[] = [
    ...parse.map((each) => ({ suite: 'parse', model, case: each, usd: 0 }) as const),
    ...explain.map((each) => ({ suite: 'explain', model, case: each, usd: 0 }) as const),
  ];
  const { runs, complete } = await runJobs({
    ai,
    jobs,
    concurrency: 4,
    maxUsd: 0,
    find: (...args) => Promise.resolve(searchMerchants(...args)),
  });
  const report = buildReport(runs, {
    createdAt: '2026-12-22T00:00:00.000Z',
    sha: '0000000',
    dirty: false,
    impl: 'fake',
    aiVersion: ai.version,
    split: 'all',
    runs: 1,
    everyCase: true,
    complete,
  });
  return { parse: must(report.parse[0], 'model'), explain: must(report.explain[0], 'model') };
}

it('scores the oracle at 100% on everything', async () => {
  const report = await evaluate(oracleAi(parse));
  expect(report.parse.failures).toEqual([]);
  expect(report.explain.failures).toEqual([]);
  expect(report.parse.all).toMatchObject({
    score: { cases: 120, passedCases: 120 },
    clarify: { precision: 1, recall: 1 },
    unsupported: { precision: 1, recall: 1 },
    tools: { recall: 1, falseUse: 0 },
    errorRate: 0,
  });
  expect(report.explain.all).toMatchObject({
    score: { cases: 24, passedCases: 24 },
    verifiedRate: 1,
    errorRate: 0,
  });
});

/** What a mutant's report says of the cases that it answers in another way than the oracle. */
async function mutate(answer: (each: ParseCase) => ParseResult) {
  const { failures, all } = (await evaluate(oracleAi(parse, answer))).parse;
  const changed = parse.filter(
    (each) => canonicalJson(answer(each)) !== canonicalJson(rightAnswer(each)),
  );
  const failed = new Set(failures.map(({ id }) => id));
  const ids = new Set(changed.map(({ id }) => id));
  return {
    failures,
    all,
    changed: changed.length,
    /** Changed, and passed all the same. */
    missed: changed.filter(({ id }) => !failed.has(id)),
    /** Left as it was, and failed. */
    blamed: failures.filter(({ id }) => !ids.has(id)),
  };
}

describe('the mutants (plan 9.5), each caught on the cases it gets wrong and no others', () => {
  it('drops a filter', async () => {
    const { failures, changed, missed, blamed } = await mutate(MUTANTS.dropsAFilter);
    expect(changed).toBeGreaterThan(90);
    expect(blamed).toEqual([]);
    // On these days nothing came in, so "money out" is everything.
    expect(missed.map(({ id }) => id)).toEqual(['es-us-gaste-ayer', 'es-us-comparar-semanas']);
    for (const { id, problems, diff } of failures) {
      expect(problems, id).toEqual([{ code: 'result' }]);
      expect(diff.length, id).toBeGreaterThan(0);
      expect(
        diff.every(({ field }) => !/^(view|period)/.test(field)),
        id,
      ).toBe(true);
    }
  });

  it('flips the sort', async () => {
    const { failures, missed, blamed } = await mutate(MUTANTS.flipsTheSort);
    expect(blamed).toEqual([]);
    expect(failures.length).toBeGreaterThanOrEqual(18);
    for (const { id, diff } of failures) {
      expect(
        diff.map(({ field }) => field),
        id,
      ).toEqual(['view.sort']);
    }
    // Plan 9.3: a list's order counts when it was asked for, and a breakdown's groups are a set.
    for (const { id, expect: wanted } of missed) {
      const view = wanted.kind === 'query' ? wanted.spec.view : null;
      if (view?.kind === 'list')
        expect([view.sort, view.limit], id).toEqual([undefined, undefined]);
      else expect(view?.kind, id).toBe('breakdown');
    }
  });

  it('picks the wrong period', async () => {
    const { failures, changed, missed, blamed } = await mutate(MUTANTS.picksTheWrongPeriod);
    expect(changed).toBeGreaterThan(90);
    expect(blamed).toEqual([]);
    // There is no Costco in any period.
    expect(missed.map(({ id }) => id)).toEqual(['en-co-lookup-costco-is-not-here']);
    for (const { id, diff } of failures) {
      expect(
        diff.map(({ field }) => field),
        id,
      ).toContain('period');
    }
  });

  it('ignores exclusions', async () => {
    const { failures, all, changed, missed, blamed } = await mutate(MUTANTS.ignoresExclusions);
    expect(changed).toBeGreaterThanOrEqual(7);
    expect([missed, blamed]).toEqual([[], []]);
    expect(all.byTag.exclusion).toMatchObject({ passedCases: 0 });
    for (const { id, diff } of failures) {
      expect(diff[0]?.field, id).toMatch(/^(categories|merchants)\.exclude$/);
    }
  });

  it('answers what it should turn down', async () => {
    const { failures, all, changed, missed, blamed } = await mutate(MUTANTS.answersOffTopic);
    expect(changed).toBeGreaterThanOrEqual(9);
    expect([missed, blamed]).toEqual([[], []]);
    expect(all.unsupported).toEqual({ precision: null, recall: 0 });
    expect(all.byTag.unsupported).toMatchObject({ passedCases: 0 });
    expect(failures.every(({ problems }) => problems[0]?.code === 'kind')).toBe(true);
  });
});
