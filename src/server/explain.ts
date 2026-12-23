import { randomUUID } from 'node:crypto';

import { z } from 'zod';

import { AiError, type AiErrorCode } from '@/ai-contract/errors';
import { ExplainEventSchema } from '@/ai-contract/schemas';
import type { ExplainEvent, ExplainInput, Trace } from '@/ai-contract/types';
import { hashSpec } from '@/core/encode';
import { buildFacts } from '@/core/facts';
import { checkNumbers } from '@/core/numbers';
import { isEmpty } from '@/core/result';
import { foldCase } from '@/core/search-text';
import type { QuerySpec } from '@/core/spec';
import { describeDataset } from '@/data/catalog';
import { routing } from '@/i18n/routing';

import { cachedExplanation, cacheExplanation, explainCacheKey } from './ai-cache';
import { aiConfig, aiEnabled } from './ai-config';
import { failed, failureFor, type AiFailure } from './ai-failure';
import { logAiRequest, type AiRequest } from './ai-log';
import { answerMeta, type AnswerMeta } from './ai-meta';
import { answerQuery } from './answer-query';
import { eventStream, type Send } from './event-stream';
import {
  admit,
  callLimit,
  patience,
  readTrace,
  settle,
  traceIn,
  tryToCache,
  type AiDeps,
} from './live-call';
import { DatasetParam, readBody } from './params';
import { mayKeepRow } from './rate-limit';
import { readSpec } from './read-spec';
import { badRequest } from './respond';

const Body = z.object({
  /** The query to explain, encoded as in the explorer's URL. */
  s: z.string().min(1),
  locale: z.enum(routing.locales),
  ds: DatasetParam,
  /** From the Turnstile widget. A stored answer doesn't need it. */
  token: z.string().optional(),
});

/**
 * The events of /api/explain: `meta`, then `delta` any number of times, then `done` or `error`. The text of
 * `done` replaces what was streamed, and is shown only if `verified`.
 */
export type ExplainEvents = {
  meta: Pick<AnswerMeta, 'source' | 'model' | 'aiVersion'>;
  delta: { text: string };
  done: { text: string; verified: boolean; meta: AnswerMeta };
  error: AiFailure;
};

type Done = Extract<ExplainEvent, { type: 'done' }>;

/**
 * The query as the model reads it: its text filter is what was looked for, folded, and not what was typed.
 * Folding drops marks, which could spell something that no description has and still match.
 */
function asMatched(spec: QuerySpec): QuerySpec {
  const { text } = spec.filters;
  if (text === undefined) return spec;
  return { ...spec, filters: { ...spec.filters, text: foldCase(text) } };
}

/**
 * Passes the text on as it comes, until the last event. `done` is null when the module breaks its contract,
 * which still costs what the trace says, if there is one.
 */
async function relay(
  events: AsyncIterator<unknown>,
  signal: AbortSignal,
  send: Send<ExplainEvents>,
): Promise<{ done: Done | null; trace: Trace | undefined }> {
  const { wait, end } = patience(signal);
  try {
    for (;;) {
      const next = await wait(events.next());
      if (next.done) return { done: null, trace: undefined };
      const event = ExplainEventSchema.safeParse(next.value).data;
      if (event?.type === 'delta') {
        send('delta', { text: event.text });
        continue;
      }
      const trace = traceIn(next.value);
      return { done: event && event.text.trim() !== '' ? event : null, trace };
    }
  } finally {
    end();
    // Lets the module clean up. Not awaited: one that ignores its signal might never answer.
    void Promise.resolve(events.return?.()).catch(() => undefined);
  }
}

/** POST /api/explain (plan 7.8): the pipeline of /api/ask, for a query, with the answer as a stream. */
export async function explain(request: Request, deps: AiDeps): Promise<Response> {
  const started = performance.now();
  const read = await readBody(request, Body);
  if (!read.ok) return badRequest('invalid_request', read.problems);
  const { locale, ds: datasetId, token } = read.body;
  const asked = readSpec(read.body.s, datasetId);
  if (!asked.ok) return badRequest('invalid_spec', asked.problems);
  const { spec } = asked;

  const { db, registered, keepAlive } = deps;
  if (!aiEnabled() || 'off' in registered) return failed({ error: 'ai_disabled' });
  const { ai } = registered;
  const { models, caps } = aiConfig();
  const by = { model: models.explain, aiVersion: ai.version };

  // The numbers are ours, never the visitor's.
  const { result } = await answerQuery(db, { datasetId, spec, locale }, deps.clock);
  // The page doesn't offer it either. It also keeps a visitor's own words from the model: the text filter is
  // the only place in a query for them, and one that matches is part of a description of ours.
  if (isEmpty(result)) return failed({ error: 'no_data' });
  const matched = asMatched(spec);
  const facts = buildFacts(matched, result, locale, describeDataset(datasetId));
  const input: ExplainInput = { locale, spec: matched, facts };

  const requestId = randomUUID();
  const specHash = await hashSpec(spec);
  const latencyMs = () => performance.now() - started;
  const log = (
    about: Pick<AiRequest, 'source' | 'result'> & Partial<AiRequest>,
    mayKeep?: () => Promise<boolean>,
  ) => {
    const asked = { requestId, route: 'explain', datasetId, locale, specHash } as const;
    return logAiRequest(db, { ...asked, ...by, latencyMs: latencyMs(), ...about }, mayKeep);
  };
  const sendDone = (
    send: Send<ExplainEvents>,
    source: AnswerMeta['source'],
    { text, verified, trace }: Omit<Done, 'type'>,
  ) => {
    const meta = answerMeta({ source, ...by, latencyMs: latencyMs() }, trace);
    send('done', { text, verified, meta });
  };

  const cacheKey = explainCacheKey({ ...by, ...input });
  const stored = await cachedExplanation(db, cacheKey, new Date());
  if (stored) {
    const { response, finished } = eventStream<ExplainEvents>(async (send) => {
      send('meta', { source: 'cache', ...by });
      send('delta', { text: stored.text });
      sendDone(send, 'cache', stored);
      await log({ source: 'cache', result: { kind: 'verified' } }, () => mayKeepRow(db, request));
    });
    keepAlive(finished);
    return response;
  }

  const live = async (): Promise<Response> => {
    const admitted = await admit(deps, 'explain', { request, token, requestId }, caps);
    if (!admitted.ok) {
      const { stored: refused, response } = admitted;
      if (refused) {
        await log({ source: 'live', ipHash: refused.ipHash, result: { error: refused.error } });
      }
      return response;
    }
    const { ipHash, reservation } = admitted;

    const left = new AbortController();
    const visitor = AbortSignal.any([request.signal, left.signal]);
    const limit = callLimit('explain', visitor, deps.timeoutMs);

    const { response, finished } = eventStream<ExplainEvents>(
      async (send) => {
        send('meta', { source: 'live', ...by });
        let done: Done | null = null;
        let trace: Trace | undefined;
        let code: AiErrorCode = 'invalid_output';
        try {
          const events = ai.explain(input, { model: by.model, signal: limit.signal, requestId });
          ({ done, trace } = await relay(events[Symbol.asyncIterator](), limit.signal, send));
          code = limit.codeForNothing();
        } catch (error) {
          code = limit.codeFor(error);
          trace = error instanceof AiError ? readTrace(error.trace) : undefined;
        }

        // The module has checked its numbers. The text stays on screen only if we find them right too.
        const verified = done !== null && done.verified && checkNumbers(done.text, facts).ok;
        if (done) sendDone(send, 'live', { ...done, verified });
        else send('error', failureFor(code));

        const costUsd = await settle(db, reservation, trace);
        const outcome = done
          ? { kind: verified ? 'verified' : 'unverified' }
          : { error: failureFor(code).error };
        await Promise.all([
          log({ source: 'live', ipHash, trace, costUsd, result: outcome }),
          done && verified
            ? tryToCache(
                cacheExplanation(
                  db,
                  cacheKey,
                  { text: done.text, verified, trace: done.trace },
                  new Date(),
                ),
              )
            : undefined,
        ]);
      },
      () => {
        left.abort();
      },
    );
    keepAlive(finished);
    return response;
  };
  const answer = live();
  // It sets money aside, so it must go on even if the visitor leaves, which ends the request on Vercel.
  keepAlive(answer);
  return answer;
}
