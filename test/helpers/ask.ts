import { describeSpec } from '@/core/describe';
import type { Locale } from '@/core/format';
import { describeDataset, type DatasetId } from '@/data/catalog';
import type { AnswerMeta } from '@/server/ai-meta';
import type { AskAnswer } from '@/server/ask';

/**
 * What /api/ask and /api/explain answer, for the component tests and the stories, which call no server.
 */

export const answerMeta = (about: Partial<AnswerMeta> = {}): AnswerMeta => ({
  source: 'live',
  model: 'claude-haiku-5-5',
  aiVersion: 'test-1',
  tokens: { input: 1234, output: 56, cacheRead: 0, cacheWrite: 0 },
  costUsd: 0.0012,
  latencyMs: 2345,
  toolCalls: [],
  ...about,
});

/** An answer as the route gives it. The options of a choice are named as the server names them. */
export function askAnswer(
  outcome: AskAnswer['outcome'],
  {
    datasetId = 'us',
    locale = 'en',
    ...about
  }: Partial<AnswerMeta> & {
    datasetId?: DatasetId;
    locale?: Locale;
  } = {},
): AskAnswer {
  return {
    outcome,
    labels:
      outcome.kind === 'clarify'
        ? outcome.options.map(
            (spec) => describeSpec(spec, locale, describeDataset(datasetId)).sentence,
          )
        : [],
    meta: answerMeta(about),
  };
}

/** An explanation that comes word by word, as the caller says, and can be held back. */
export function explanation() {
  const encoder = new TextEncoder();
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      controller = c;
    },
  });
  const send = (event: string, data: unknown) => {
    controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
  };
  return {
    response: new Response(body, { headers: { 'Content-Type': 'text/event-stream' } }),
    word: (text: string) => {
      send('delta', { text });
    },
    done: (text: string, verified: boolean) => {
      send('done', { text, verified, meta: answerMeta() });
      controller.close();
    },
  };
}
