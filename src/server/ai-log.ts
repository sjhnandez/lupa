import type { Trace } from '@/ai-contract/types';
import { costUsd } from '@/core/pricing';
import type { DatasetId } from '@/data/catalog';
import type { Db } from '@/db/client';
import { aiRequests } from '@/db/schema';
import type { Locale } from '@/i18n/routing';

import type { AiRoute } from './ai-config';
import { tokenTotals } from './ai-meta';
import { reasonFor } from '@/db/reason';

/** One request to the AI routes, however it was answered (plan 6.5, 10.5). */
export type AiRequest = {
  requestId: string;
  route: AiRoute;
  source: 'recorded' | 'cache' | 'live';
  datasetId: DatasetId;
  locale: Locale;
  /** What was asked: a question for `ask`, the hash of a query for `explain`. */
  question?: string;
  specHash?: string;
  /** What came of it: the kind of answer, or the code of the error. */
  result: { kind: string } | { error: string };
  model: string | null;
  aiVersion: string | null;
  /** Only for calls made now. A recorded or stored answer uses no tokens. */
  trace?: Trace;
  /** What the budget counted for it, when that isn't what the trace adds up to. */
  costUsd?: number;
  latencyMs: number;
  ipHash?: string;
};

function row(request: AiRequest) {
  const { result, trace } = request;
  const calls = trace?.calls ?? [];
  const tokens = tokenTotals(calls);
  // The visitor left: nothing went wrong.
  const aborted = 'error' in result && result.error === 'aborted';
  return {
    route: request.route,
    source: request.source,
    datasetId: request.datasetId,
    locale: request.locale,
    question: request.question,
    specHash: request.specHash,
    resultKind: aborted ? 'aborted' : 'kind' in result ? result.kind : null,
    errorCode: 'error' in result && !aborted ? result.error : null,
    model: request.model,
    aiVersion: request.aiVersion,
    inputTokens: tokens.input,
    outputTokens: tokens.output,
    cacheReadTokens: tokens.cacheRead,
    cacheWriteTokens: tokens.cacheWrite,
    costUsd: (request.costUsd ?? costUsd(calls)).toFixed(6),
    latencyMs: Math.round(request.latencyMs),
    toolCalls: trace?.toolCalls.length ?? 0,
    ipHash: request.ipHash,
  };
}

/**
 * Keeps a request in `ai_requests` for 30 days, if `mayKeep` agrees, and writes a line to the log without the
 * question or the address. Never throws: the visitor has their answer, whether or not this works.
 */
export async function logAiRequest(
  db: Db,
  request: AiRequest,
  mayKeep: () => Promise<boolean> = () => Promise.resolve(true),
): Promise<void> {
  const stored = row(request);
  const { requestId } = request;
  console.info(
    // JSON leaves out what is undefined.
    JSON.stringify({
      event: 'ai_request',
      requestId,
      ...stored,
      question: undefined,
      ipHash: undefined,
    }),
  );
  try {
    if (await mayKeep()) await db.insert(aiRequests).values(stored);
  } catch (error) {
    console.error(`ai_requests: ${requestId} wasn't stored: ${reasonFor(error)}`);
  }
}

/**
 * Notes a request that was turned away by the bot check or a limit. In the log only: anyone can send as
 * many of these as they like, and they would fill the table.
 */
export function logTurnedAway(requestId: string, route: AiRoute, reason: string): void {
  console.info(JSON.stringify({ event: 'ai_turned_away', requestId, route, reason }));
}
