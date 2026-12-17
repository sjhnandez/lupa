import type { Trace } from './types.ts';

/** Every failure the AI module may report (plan 7.9); the routes map each to a response (7.8). */
export const AI_ERROR_CODES = [
  'timeout',
  'rate_limited',
  'overloaded',
  'refused',
  'invalid_output',
  'aborted',
  'upstream',
] as const;
export type AiErrorCode = (typeof AI_ERROR_CODES)[number];

/**
 * `trace` says what was used before it failed, so that the budget counts what that cost. Without one the
 * budget counts everything set aside for the call (ADR 0008).
 */
export class AiError extends Error {
  readonly code: AiErrorCode;
  readonly trace: Trace | undefined;

  constructor(
    code: AiErrorCode,
    message?: string,
    { trace, ...options }: ErrorOptions & { trace?: Trace } = {},
  ) {
    super(message ?? code, options);
    this.name = 'AiError';
    this.code = code;
    this.trace = trace;
  }
}
