import { costUsd, type Usage } from '@/core/pricing';
import type { ModelId } from '@/ai-contract/types';
import type { EvalReport } from '@/server/eval-report';

/** What a run will cost (plan 9.4), so that it can refuse to start. */

export type Suite = 'parse' | 'explain';

/**
 * What one question takes when no report says: a prompt read from the cache, one or two calls and a little
 * thinking for Parse; a short prompt and two sentences for Explain. Guesses on the high side, which put the
 * full sweep near the USD 8–10 of plan 9.5.
 */
const TYPICAL: Record<Suite, Omit<Usage, 'model'>> = {
  parse: { inputTokens: 1000, cacheReadTokens: 8000, cacheWriteTokens: 200, outputTokens: 450 },
  explain: { inputTokens: 1200, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 200 },
};

/** The cost of one question: what it was in the last real report, or a guess for a model not in it. */
export function usdPerQuestion(suite: Suite, model: ModelId, last: EvalReport | null): number {
  const known =
    last?.impl === 'real' ? last[suite].find((each) => each.model === model) : undefined;
  // A mean of 0 can only come from runs that failed before they used anything.
  return known?.all.meanUsd || costUsd([{ model, ...TYPICAL[suite] }]);
}
