import { randomUUID } from 'node:crypto';

import { z } from 'zod';

import { AiError, type AiErrorCode } from '@/ai-contract/errors';
import type { AiModule, ParseOutcome, ParseResult, Trace } from '@/ai-contract/types';
import { describeSpec } from '@/core/describe';
import { cleanQuestion, MAX_QUESTION } from '@/core/question';
import { CATALOGS, describeDataset, specCatalog, type DatasetId } from '@/data/catalog';
import { localDate } from '@/data/materialize';
import { findMerchants } from '@/db/find-merchants';
import { routing, type Locale } from '@/i18n/routing';

import { askCacheKey, cachedOutcome, cacheOutcome } from './ai-cache';
import { aiConfig, aiEnabled, type AiConfig } from './ai-config';
import { failed, failureFor } from './ai-failure';
import { logAiRequest, type AiRequest } from './ai-log';
import { answerMeta, type AnswerMeta } from './ai-meta';
import { catalogContext } from './catalog-context';
import { recordedAnswer } from './examples';
import {
  admit,
  callLimit,
  readTrace,
  settle,
  tryToCache,
  untilStopped,
  type AiDeps,
} from './live-call';
import { readOutcome } from './outcome';
import { DatasetParam, readBody } from './params';
import { mayKeepRow } from './rate-limit';
import { badRequest, uncached } from './respond';

const Body = z.object({
  question: z.string().transform((text, ctx) => {
    const question = cleanQuestion(text);
    if (question !== null) return question;
    ctx.addIssue({
      code: 'custom',
      message: `A question has 1 to ${String(MAX_QUESTION)} characters.`,
    });
    return z.NEVER;
  }),
  locale: z.enum(routing.locales),
  ds: DatasetParam,
  /** From the Turnstile widget. Examples and stored answers don't need it. */
  token: z.string().optional(),
});

/**
 * What /api/ask answers with when it has an answer. `labels` names each option of a choice, in order, and is
 * empty otherwise: the sentences need the names of merchants, which the browser doesn't have.
 */
export type AskAnswer = { outcome: ParseResult; labels: string[]; meta: AnswerMeta };

type Live = {
  request: Request;
  token: string | undefined;
  requestId: string;
  ai: AiModule;
  config: AiConfig;
  question: string;
  locale: Locale;
  datasetId: DatasetId;
  today: string;
  cacheKey: string;
  respond: (
    outcome: ParseOutcome,
    from: Pick<AnswerMeta, 'source' | 'model' | 'aiVersion' | 'recordedOn'>,
  ) => Response;
  log: (
    about: Pick<AiRequest, 'source' | 'result'> & Partial<AiRequest>,
    mayKeep?: () => Promise<boolean>,
  ) => Promise<void>;
};

/** Steps 5 to 11 of plan 7.8: a question that nobody has an answer to yet. */
async function askLive(deps: AiDeps, live: Live): Promise<Response> {
  const { db } = deps;
  const { request, requestId, ai, question, locale, datasetId, today, log } = live;
  const { models, caps } = live.config;
  const about = { source: 'live', model: models.ask, aiVersion: ai.version } as const;

  const admitted = await admit(deps, 'ask', live, caps);
  if (!admitted.ok) {
    const { stored, response } = admitted;
    if (stored) await log({ ...about, ipHash: stored.ipHash, result: { error: stored.error } });
    return response;
  }
  const { ipHash, reservation } = admitted;

  const limit = callLimit('ask', request.signal, deps.timeoutMs);
  let outcome: ParseOutcome | null = null;
  let trace: Trace | undefined;
  let code: AiErrorCode = 'invalid_output';
  try {
    const returned: unknown = await untilStopped(
      ai.parse(
        {
          question,
          locale,
          context: catalogContext(datasetId, locale, today),
          tools: {
            findMerchants: (query, most) => findMerchants(db.$client, datasetId, query, most),
          },
        },
        { model: models.ask, signal: limit.signal, requestId },
      ),
      limit.signal,
    );
    outcome = readOutcome(returned, specCatalog(datasetId));
    code = limit.codeForNothing();
    // An answer that can't be used was paid for all the same.
    trace = outcome?.trace ?? readTrace((returned as { trace?: unknown } | null)?.trace);
  } catch (error) {
    code = limit.codeFor(error);
    trace = error instanceof AiError ? readTrace(error.trace) : undefined;
  }

  const costUsd = await settle(db, reservation, trace);
  const result = outcome ? { kind: outcome.result.kind } : { error: failureFor(code).error };
  await Promise.all([
    log({ ...about, ipHash, trace, costUsd, result }),
    outcome && tryToCache(cacheOutcome(db, live.cacheKey, outcome, new Date())),
  ]);
  return outcome ? live.respond(outcome, about) : failed(failureFor(code));
}

/** POST /api/ask: the eleven steps of plan 7.8, in order. */
export async function ask(request: Request, deps: AiDeps): Promise<Response> {
  const started = performance.now();
  const read = await readBody(request, Body);
  if (!read.ok) return badRequest('invalid_request', read.problems);
  const { question, locale, ds: datasetId, token } = read.body;

  const { db, registered, keepAlive } = deps;
  if (!aiEnabled() || 'off' in registered) return failed({ error: 'ai_disabled' });
  const { ai } = registered;

  const requestId = randomUUID();
  const today = localDate(CATALOGS[datasetId].dataset.timeZone, deps.clock());
  const latencyMs = () => performance.now() - started;
  const log: Live['log'] = (about, mayKeep) => {
    const asked = { requestId, route: 'ask', datasetId, locale, question } as const;
    const by = { model: null, aiVersion: null };
    return logAiRequest(db, { ...asked, ...by, latencyMs: latencyMs(), ...about }, mayKeep);
  };
  // Nothing stops anyone from asking for these again and again, but the table must not grow with them.
  const mayKeep = () => mayKeepRow(db, request);
  const respond: Live['respond'] = ({ result, trace }, from) => {
    const { source, model, aiVersion, recordedOn } = from;
    const about = { source, model, aiVersion, ...(recordedOn && { recordedOn }) };
    const meta = answerMeta({ ...about, latencyMs: latencyMs() }, trace);
    const options = result.kind === 'clarify' ? result.options : [];
    const dataset = describeDataset(datasetId);
    const labels = options.map((spec) => describeSpec(spec, locale, dataset).sentence);
    return uncached({ outcome: result, labels, meta } satisfies AskAnswer);
  };

  const recording = recordedAnswer({ question, datasetId, locale, today });
  if (recording) {
    const { outcome, model, aiVersion, recordedOn } = recording;
    const from = { source: 'recorded', model, aiVersion } as const;
    keepAlive(log({ ...from, result: { kind: outcome.result.kind } }, mayKeep));
    return respond(outcome, { ...from, recordedOn });
  }

  const config = aiConfig();
  const model = config.models.ask;
  const asked = { aiVersion: ai.version, model, locale, datasetId, today, question };
  const cacheKey = askCacheKey(asked);
  const stored = await cachedOutcome(db, cacheKey, specCatalog(datasetId), new Date());
  if (stored) {
    const from = { source: 'cache', model, aiVersion: ai.version } as const;
    keepAlive(log({ ...from, result: { kind: stored.result.kind } }, mayKeep));
    return respond(stored, from);
  }

  const context = { request, token, requestId, ai, config, cacheKey, respond, log };
  const answer = askLive(deps, { ...context, question, locale, datasetId, today });
  // So that the budget is settled even if the visitor leaves, which ends the request on Vercel.
  keepAlive(answer);
  return answer;
}
