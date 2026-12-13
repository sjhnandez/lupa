/** Every failure the AI module may report (plan 7.9); the routes map each to a response (7.8). */
export type AiErrorCode =
  'timeout' | 'rate_limited' | 'overloaded' | 'refused' | 'invalid_output' | 'aborted' | 'upstream';

export class AiError extends Error {
  readonly code: AiErrorCode;

  constructor(code: AiErrorCode, message?: string, options?: ErrorOptions) {
    super(message ?? code, options);
    this.name = 'AiError';
    this.code = code;
  }
}
