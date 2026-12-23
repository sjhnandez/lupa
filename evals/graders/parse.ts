import { PARSE_LIMITS, parseProblems } from '@/ai-contract/checks';
import { ParseOutcomeSchema } from '@/ai-contract/schemas';
import type { ParseResult } from '@/ai-contract/types';
import { validateSpec } from '@/core/validate';
import { specCatalog } from '@/data/catalog';
import type { Difference, Problem } from '@/server/eval-report';

import type { ParseCase } from '../cases';

import { diffSpecs, sameResult, type About } from './same-result';

export type ParseGrade = {
  /** Empty when the answer is right. */
  problems: Problem[];
  /** The answer, or null when it can't be read as one. */
  actual: ParseResult | null;
  diff: Difference[];
};

/** Grades one answer to a parse case (plan 9.3). `ms` is how long it took. */
export function gradeParse(each: ParseCase, outcome: unknown, ms: number): ParseGrade {
  const about: About = each;
  const catalog = specCatalog(each.dataset);
  const problems: Problem[] = parseProblems(outcome, catalog).map((detail) => ({
    code: 'contract',
    detail,
  }));
  if (ms > PARSE_LIMITS.ms) problems.push({ code: 'slow', detail: `${String(Math.round(ms))} ms` });

  const actual = ParseOutcomeSchema.safeParse(outcome).data?.result ?? null;
  const { expect } = each;
  let diff: Difference[] = [];
  if (actual === null) return { problems, actual, diff };
  if (actual.kind !== expect.kind) {
    return { problems: [...problems, { code: 'kind' }], actual, diff };
  }

  // The engine runs valid specs only. The contract's problems already say when one isn't.
  const valid = (spec: unknown) => validateSpec(spec, catalog).ok;
  if (expect.kind === 'query' && actual.kind === 'query' && valid(actual.spec)) {
    if (!sameResult(expect.spec, actual.spec, about)) {
      problems.push({ code: 'result' });
      diff = diffSpecs(expect.spec, actual.spec, about);
    }
  }
  if (expect.kind === 'clarify' && actual.kind === 'clarify') {
    const { acceptable } = expect;
    if (actual.dimension !== expect.dimension) problems.push({ code: 'dimension' });
    if (
      acceptable &&
      !actual.options.some((option) => valid(option) && sameResult(acceptable, option, about))
    ) {
      problems.push({ code: 'options' });
    }
  }
  if (expect.kind === 'unsupported' && actual.kind === 'unsupported') {
    if (!expect.reasons.includes(actual.reason)) problems.push({ code: 'reason' });
  }
  return { problems, actual, diff };
}
