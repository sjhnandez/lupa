/**
 * The fake AI module (plan 7.10): used locally, in CI, in Storybook and in end-to-end tests,
 * never in production. src/ai/index.ts re-exports it until the maintainer's module replaces the stub.
 *
 * M0 placeholder: every question is off topic, and Explain finishes with an empty, verified text.
 * M3 adds the oracle, the magic prefixes, the keyword heuristic and the streamed template.
 */
import { AiError } from './errors';
import type { AiModule, CreateAi, ExplainEvent, ParseOutcome, Trace } from './types';

export const FAKE_AI_VERSION = 'fake-0';

function emptyTrace(): Trace {
  return { calls: [], toolCalls: [], repairs: 0 };
}

function rejectIfAborted(signal: AbortSignal): void {
  if (signal.aborted)
    throw new AiError('aborted', 'The request was aborted.', { cause: signal.reason });
}

export const createFakeAi: CreateAi = (): AiModule => ({
  version: FAKE_AI_VERSION,

  parse(_input, opts): Promise<ParseOutcome> {
    try {
      rejectIfAborted(opts.signal);
    } catch (error) {
      return Promise.reject(error instanceof Error ? error : new AiError('upstream'));
    }
    return Promise.resolve({
      result: { kind: 'unsupported', reason: 'off_topic' },
      trace: emptyTrace(),
    });
  },

  // eslint-disable-next-line @typescript-eslint/require-await -- M0 placeholder: nothing to wait for until M3 streams words 30 ms apart
  async *explain(_input, opts): AsyncGenerator<ExplainEvent> {
    rejectIfAborted(opts.signal);
    yield { type: 'done', text: '', verified: true, trace: emptyTrace() };
  },
});
