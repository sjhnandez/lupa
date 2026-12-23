import { encodeSpec } from '@/core/encode';
import type { QuerySpec } from '@/core/spec';
import type { DatasetId } from '@/data/catalog/types';
import type { Locale } from '@/i18n/routing';
import type { AiFailure } from '@/server/ai-failure';
import type { AskAnswer } from '@/server/ask';
import type { ExplainEvents } from '@/server/explain';

import { botToken } from './turnstile';

export { botToken };

/**
 * The browser's side of /api/ask and /api/explain (plan 7.7, 7.8). It loads with the first question, not
 * with the page, whose JavaScript budget has no room for it (ADR 0006).
 */

/** Why there is no answer: what the server said, or that it couldn't be reached. */
export type Failure = AiFailure | { error: 'offline' };

const OFFLINE: Failure = { error: 'offline' };

/** Every failure the interface has a text for (plan 4.6). A record, so that a new one can't be left out. */
const FAILURES: Record<AiFailure['error'], true> = {
  ai_disabled: true,
  no_data: true,
  bot_check_failed: true,
  rate_limited: true,
  budget_exhausted: true,
  ai_busy: true,
  ai_timeout: true,
  ai_refused: true,
  invalid_output: true,
  ai_failed: true,
  aborted: true,
};

const isAiFailure = (body: unknown): body is AiFailure =>
  typeof body === 'object' &&
  body !== null &&
  'error' in body &&
  typeof body.error === 'string' &&
  Object.hasOwn(FAILURES, body.error);

/**
 * A failure the server described. The routes' other errors (`invalid_request`, `invalid_spec`,
 * `query_timeout`, `internal`) and anything else, such as a platform's error page, are ours to have failed.
 */
async function failureOf(response: Response): Promise<Failure> {
  const body: unknown = await response.json().catch(() => null);
  return isAiFailure(body) ? body : { error: 'ai_failed' };
}

const post = (path: string, body: object, signal: AbortSignal) =>
  fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });

type About = { datasetId: DatasetId; locale: Locale; token: string | undefined };

/** Asks a question. Rejects only when `signal` fires. */
export async function askQuestion(
  { question, datasetId, locale, token }: About & { question: string },
  signal: AbortSignal,
): Promise<AskAnswer | { failure: Failure }> {
  try {
    const response = await post('/api/ask', { question, ds: datasetId, locale, token }, signal);
    if (!response.ok) return { failure: await failureOf(response) };
    return (await response.json()) as AskAnswer;
  } catch (error) {
    if (signal.aborted) throw error;
    return { failure: OFFLINE };
  }
}

/**
 * Asks a question, with a token from the bot check. An example is first asked without one, since a recorded
 * answer needs none and comes at once; only if it isn't recorded is it asked again with a token. `botCheck` is
 * where the check shows if it needs the visitor, and `onInteractive` hears when it starts and stops
 * waiting for them. Rejects only when `signal` fires.
 */
export async function askChecked(
  {
    question,
    isExample,
    datasetId,
    locale,
  }: Omit<About, 'token'> & {
    question: string;
    isExample: boolean;
  },
  botCheck: HTMLElement | null,
  signal: AbortSignal,
  onInteractive: (isWaiting: boolean) => void,
): Promise<AskAnswer | { failure: Failure }> {
  const ask = (token: string | undefined) =>
    askQuestion({ question, datasetId, locale, token }, signal);
  const first = isExample ? await ask(undefined) : null;
  if (first && !('failure' in first && first.failure.error === 'bot_check_failed')) return first;
  return ask(botCheck ? await botToken(botCheck, { locale, signal, onInteractive }) : undefined);
}

export type ServerEvent = { event: string; data: string };

/**
 * The server-sent events in a stream, as they come. EventSource can't be used, since it only sends GET.
 * It reads what our own server writes: one `event` and one `data` line each, with a blank line after.
 */
export async function* serverEvents(
  body: ReadableStream<Uint8Array>,
): AsyncGenerator<ServerEvent, void> {
  const reader = body.getReader();
  // Keeps the first bytes of a letter whose last ones are in the next chunk.
  const decoder = new TextDecoder();
  let pending = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      pending += decoder.decode(value, { stream: true });
      const blocks = pending.split('\n\n');
      pending = blocks.pop() ?? '';
      for (const block of blocks) {
        const field = (name: string) =>
          block
            .split('\n')
            .find((line) => line.startsWith(`${name}: `))
            ?.slice(name.length + 2);
        yield { event: field('event') ?? 'message', data: field('data') ?? '' };
      }
    }
  } finally {
    // Also when the reader stops early: the server then hears that nobody is listening.
    await reader.cancel().catch(() => undefined);
  }
}

export type Explained = ExplainEvents['done'] | { failure: Failure };

/**
 * Asks for an explanation and passes its words on as they come. Resolves with the last event. Rejects only
 * when `signal` fires.
 */
export async function explainView(
  { spec, datasetId, locale, token }: About & { spec: QuerySpec },
  onText: (text: string) => void,
  signal: AbortSignal,
): Promise<Explained> {
  try {
    const body = { s: encodeSpec(spec), ds: datasetId, locale, token };
    const response = await post('/api/explain', body, signal);
    if (!response.ok || !response.body) return { failure: await failureOf(response) };
    for await (const { event, data } of serverEvents(response.body)) {
      if (event === 'delta') onText((JSON.parse(data) as ExplainEvents['delta']).text);
      if (event === 'done') return JSON.parse(data) as ExplainEvents['done'];
      if (event === 'error') return { failure: JSON.parse(data) as ExplainEvents['error'] };
    }
    // It ended without a last event: the function was cut off.
    return { failure: { error: 'ai_failed' } };
  } catch (error) {
    if (signal.aborted) throw error;
    return { failure: OFFLINE };
  }
}
