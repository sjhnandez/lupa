import { createFakeAi, exampleOracle } from '@/ai-contract/fake';
import type { AiModule, ParseInput, ParseResult, QuerySpec } from '@/ai-contract/types';
import { canonicalJson } from '@/core/encode';

import type { ParseCase } from './cases';

/**
 * The fake that knows the cases (plan 7.10): it answers each with what it expects, so it has to score
 * 100%. Anything less means that a grader, the runner or a case is wrong.
 */

/** What would be right for a case. */
export function rightAnswer({ expect }: ParseCase): ParseResult {
  switch (expect.kind) {
    case 'query':
      return expect;
    case 'unsupported':
      return { kind: 'unsupported', reason: expect.reasons[0] ?? 'off_topic' };
    case 'clarify': {
      const some: QuerySpec[] = [
        ...(expect.acceptable ? [expect.acceptable] : []),
        { v: 1, filters: {}, view: { kind: 'list' } },
        { v: 1, filters: {}, view: { kind: 'total', metric: 'count' } },
      ];
      const distinct = [...new Map(some.map((spec) => [canonicalJson(spec), spec])).values()];
      return { kind: 'clarify', dimension: expect.dimension, options: distinct.slice(0, 2) };
    }
  }
}

/** The case that is being asked. Two may share a question, on another date or dataset. */
export function caseFinder(cases: readonly ParseCase[]) {
  const key = (locale: string, dataset: string, today: string, question: string) =>
    [locale, dataset, today, question].join('\n');
  const known = new Map(
    cases.map((each) => [key(each.locale, each.dataset, each.today, each.question), each]),
  );
  return ({ locale, context, question }: ParseInput): ParseCase | undefined =>
    known.get(key(locale, context.dataset, context.today, question));
}

/**
 * A fake that gives `answer` for each case, looking up first the merchants that the case mentions, as a
 * module should. Any other question goes to the fake as it is.
 */
export function oracleAi(
  cases: readonly ParseCase[],
  answer: (each: ParseCase) => ParseResult = rightAnswer,
): AiModule {
  const find = caseFinder(cases);
  const fake = createFakeAi(
    { apiKey: '' },
    {
      wordMs: 0,
      oracle: (input) => {
        const each = find(input);
        return each ? answer(each) : exampleOracle(input);
      },
    },
  );
  return {
    ...fake,
    async parse(input, options) {
      const toolCalls = [];
      for (const query of find(input)?.mentions ?? []) {
        const since = performance.now();
        const found = await input.tools.findMerchants(query);
        toolCalls.push({
          name: 'findMerchants',
          input: { query },
          resultCount: found.length,
          latencyMs: performance.now() - since,
        });
      }
      const { result, trace } = await fake.parse(input, options);
      return { result, trace: { ...trace, toolCalls } };
    },
  };
}
