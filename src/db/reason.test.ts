import { DrizzleQueryError } from 'drizzle-orm/errors';
import { describe, expect, it } from 'vitest';

import { QueryTimeoutError } from './run-query.ts';

import { reasonFor } from './reason.ts';

describe('reasonFor', () => {
  it.each<[string, unknown, string]>([
    ['the message of an error', new Error('disk full'), 'disk full'],
    ['its name when it has none', new TypeError(), 'TypeError'],
    ['what was thrown, when it is no error', 'odd', 'odd'],
    [
      "Drizzle's cause, without the statement or its parameters",
      new DrizzleQueryError('insert into t values ($1)', ['a-value'], new Error('disk full')),
      'disk full',
    ],
    [
      'no statement even when Drizzle gives no cause',
      new DrizzleQueryError('insert into t values ($1)', ['a-value']),
      'A query failed for no given reason.',
    ],
    [
      'one reason per address when a host has several',
      new AggregateError([new Error('refused ::1'), new Error('refused 127.0.0.1')]),
      'refused ::1; refused 127.0.0.1',
    ],
    [
      'the message of an AggregateError that has one',
      new AggregateError([new Error('refused ::1')], 'every address refused'),
      'every address refused',
    ],
    [
      "our own message over the driver's, when ours says more",
      new QueryTimeoutError({ cause: new Error('canceling statement') }),
      'The query took longer than 2s.',
    ],
  ])('gives %s', (_, error, reason) => {
    expect(reasonFor(error)).toBe(reason);
  });
});
