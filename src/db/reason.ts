import { DrizzleQueryError } from 'drizzle-orm/errors';

/**
 * Why something failed, in one line for the log. Two kinds of error don't say so in their message:
 * Drizzle's holds the whole statement with every parameter, and the reason in `cause`; and when a
 * host has several addresses and none answers, Node's is empty, with one error per address.
 */
export function reasonFor(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  if (error instanceof DrizzleQueryError) {
    return error.cause ? reasonFor(error.cause) : 'A query failed for no given reason.';
  }
  if (error instanceof AggregateError && error.message === '') {
    return error.errors.map(reasonFor).join('; ');
  }
  return error.message || error.name;
}
