import { normalizeQuestion } from '../core/question.ts';
import type { QuerySpec } from '../core/spec.ts';
import { examples } from '../data/examples.ts';

import { AiError, type AiErrorCode } from './errors.ts';
import { guess } from './heuristic.ts';
import type {
  AiModule,
  CallOptions,
  ExplainEvent,
  ExplainInput,
  ParseInput,
  ParseOutcome,
  ParseResult,
  Trace,
} from './types.ts';

/**
 * The fake AI module (plan 7.10): used locally, in CI, in Storybook and in end-to-end tests, never in
 * production. src/ai/index.ts re-exports it until the maintainer's module replaces the stub.
 *
 * It answers, in this order: a magic prefix, the oracle (questions whose answer is known), and a guess by
 * keywords. Everything else is off topic.
 */

/** Starts with "fake", which is how the registry keeps it out of production. */
export const FAKE_AI_VERSION = 'fake-1';

/** The known answer to a question, or undefined. The examples by default; the evals bring their cases. */
export type Oracle = (input: ParseInput) => ParseResult | undefined;

export type FakeOptions = {
  oracle?: Oracle;
  /** The time between two words of Explain; end-to-end tests slow it down to have time to stop it. */
  wordMs?: number;
};

/** How long `#slow` takes, and the time between two words of Explain. */
export const SLOW_MS = 3000;
export const WORD_MS = 30;

export const exampleOracle: Oracle = ({ question, context }) => {
  const wanted = normalizeQuestion(question);
  // A question can be in either language, whatever the interface's.
  const example = (['en', 'es'] as const)
    .flatMap((locale) => examples(context.dataset, locale, context.today))
    .find((each) => normalizeQuestion(each.question) === wanted);
  return example && { kind: 'query', spec: example.spec };
};

const ERRORS: Record<string, AiErrorCode> = {
  '#busy': 'overloaded',
  '#timeout': 'timeout',
  '#refused': 'refused',
  '#invalid': 'invalid_output',
};

const CLARIFY = { us: ['us_uber', 'us_uber_eats'], co: ['co_didi', 'co_didi_food'] } as const;

function clarify({ context }: ParseInput): ParseResult {
  const options = CLARIFY[context.dataset].map((id): QuerySpec => ({
    v: 1,
    filters: { merchants: { include: [id] }, direction: 'out' },
    view: { kind: 'total', metric: 'sum' },
  }));
  return { kind: 'clarify', dimension: 'merchant', options };
}

/** One call that cost nothing, so that what reads a trace has something to read. Failures have one too. */
const trace = (since: number): Trace => ({
  calls: [
    {
      model: 'fake',
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      latencyMs: Math.round(performance.now() - since),
      stopReason: 'end_turn',
    },
  ],
  toolCalls: [],
  repairs: 0,
});

const aborted = (signal: AbortSignal, since: number) =>
  new AiError('aborted', 'The request was aborted.', { cause: signal.reason, trace: trace(since) });

function wait(ms: number, signal: AbortSignal): Promise<void> {
  const start = performance.now();
  return new Promise((resolve, reject) => {
    const stop = () => {
      clearTimeout(timer);
      reject(aborted(signal, start));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', stop);
      resolve();
    }, ms);
    if (signal.aborted) stop();
    else signal.addEventListener('abort', stop, { once: true });
  });
}

/** Up to two sentences from the facts, with their numbers as they are written there. */
export function explainFacts({ locale, facts }: ExplainInput): string {
  const { main, numbers, question } = facts;
  if (!main) {
    return locale === 'es' ? 'No hay datos que resumir.' : 'There is no data to sum up.';
  }
  const next = numbers.find((fact) => fact.label !== main.label && fact.kind === 'money');
  const first = `${question.replace(/\.$/, '')}: ${main.formatted}.`;
  return next ? `${first} ${next.label}: ${next.formatted}.` : first;
}

export function createFakeAi(
  _deps: { apiKey: string },
  { oracle = exampleOracle, wordMs = WORD_MS }: FakeOptions = {},
): AiModule {
  const answer = (input: ParseInput): ParseResult => {
    const known = oracle(input);
    if (known) return known;
    const spec = guess(input.question, input.context);
    return spec ? { kind: 'query', spec } : { kind: 'unsupported', reason: 'off_topic' };
  };

  return {
    version: FAKE_AI_VERSION,

    async parse(input: ParseInput, { signal }: CallOptions): Promise<ParseOutcome> {
      const start = performance.now();
      const [, prefix = '', rest = ''] = /^(#[a-z]+)?\s*(.*)$/su.exec(input.question) ?? [];
      await wait(prefix === '#slow' ? SLOW_MS : 0, signal);

      const code = ERRORS[prefix];
      if (code) {
        throw new AiError(code, `The fake was asked for "${code}".`, { trace: trace(start) });
      }
      const result: ParseResult =
        prefix === '#clarify'
          ? clarify(input)
          : prefix === '#off'
            ? { kind: 'unsupported', reason: 'off_topic' }
            : answer({ ...input, question: prefix === '#slow' ? rest : input.question });
      return { result, trace: trace(start) };
    },

    async *explain(input: ExplainInput, { signal }: CallOptions): AsyncGenerator<ExplainEvent> {
      const start = performance.now();
      const text = explainFacts(input);
      // Each word with the space after it, so that the deltas add up to the text.
      for (const word of text.match(/\S+\s*/g) ?? []) {
        await wait(wordMs, signal);
        yield { type: 'delta', text: word };
      }
      if (signal.aborted) throw aborted(signal, start);
      yield { type: 'done', text, verified: true, trace: trace(start) };
    },
  };
}
