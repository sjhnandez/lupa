import type { Trace } from '@/ai-contract/types';
import { costUsd } from '@/core/pricing';

import type { AiRequest } from './ai-log';

/**
 * What the interface shows under "How this was answered" (plan 4.2). The tokens, the cost and the tool
 * calls are those of the answer, also when it was made earlier: `source` says whether it was. `latencyMs`
 * is how long this request took.
 */
export type AnswerMeta = {
  source: AiRequest['source'];
  model: string;
  aiVersion: string;
  tokens: TokenTotals;
  costUsd: number;
  latencyMs: number;
  toolCalls: Trace['toolCalls'];
  /** The day an example's answer was recorded, YYYY-MM-DD. */
  recordedOn?: string;
};

export type TokenTotals = { input: number; output: number; cacheRead: number; cacheWrite: number };

export function tokenTotals(calls: Trace['calls']): TokenTotals {
  const total = (count: (call: Trace['calls'][number]) => number) =>
    calls.reduce((sum, call) => sum + count(call), 0);
  return {
    input: total((call) => call.inputTokens),
    output: total((call) => call.outputTokens),
    cacheRead: total((call) => call.cacheReadTokens),
    cacheWrite: total((call) => call.cacheWriteTokens),
  };
}

export function answerMeta(
  about: Pick<AnswerMeta, 'source' | 'model' | 'aiVersion' | 'latencyMs' | 'recordedOn'>,
  { calls, toolCalls }: Trace,
): AnswerMeta {
  return {
    ...about,
    latencyMs: Math.round(about.latencyMs),
    tokens: tokenTotals(calls),
    costUsd: costUsd(calls),
    toolCalls,
  };
}
