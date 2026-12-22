// Cases for lupa/log-reasons (test/log-reasons.test.ts). Each line marked ✗ must be reported, and
// no other line. It is checked by tsc like any file, so every case compiles.
import { DrizzleQueryError } from 'drizzle-orm/errors';

declare const reasonFor: (error: unknown) => string;
declare const step: string;

export function cases(thrown: unknown, failure: Error, query: DrizzleQueryError) {
  // The M1.3 cron: the message, through a variable.
  const message = thrown instanceof Error ? thrown.message : String(thrown); // ✗
  console.error(`cron/daily: ${step} failed: ${message}`);

  // Any name, since the type decides.
  console.error(failure.message); // ✗
  console.error(query.stack); // ✗
  console.error(failure['message']); // ✗
  const { message: text } = query; // ✗
  console.error(text);

  // The error itself, which prints its message.
  console.error(`failed: ${failure}`); // ✗
  console.error(String(query)); // ✗
  console.error(failure); // ✗
  console.error({ error: failure }); // ✗
  console.error('failed', thrown); // ✗
  console.error(`failed: ${String(thrown)}`); // ✗
  console.error([query]); // ✗
  if (thrown instanceof Error) console.error(thrown.cause); // ✗
  const wrapped = `wrapped: ${failure}`; // ✗

  // Fine: the reason, other values' messages, and an unknown value wrapped rather than logged.
  console.error(`cron/daily: ${step} failed: ${reasonFor(thrown)}`);
  console.error({ step, reason: reasonFor(failure) });
  const issue = { message: 'too long', path: ['text'] };
  console.error(issue.message);
  const broken = thrown instanceof Error ? thrown : new Error(String(thrown));
  return [wrapped, broken, `${step}: ${String(3)}`];
}
