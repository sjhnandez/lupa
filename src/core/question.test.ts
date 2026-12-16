import { describe, expect, it } from 'vitest';

import { cleanQuestion, MAX_QUESTION } from './question';

describe('cleanQuestion', () => {
  it.each([
    ['How much on coffee?', 'How much on coffee?'],
    ['  ¿Cuánto gasté?\n', '¿Cuánto gasté?'],
    ['café', 'café'],
    ['one\u0000two\tthree', 'one two three'],
    ['x'.repeat(MAX_QUESTION), 'x'.repeat(MAX_QUESTION)],
    [` ${'x'.repeat(MAX_QUESTION)} `, 'x'.repeat(MAX_QUESTION)],
  ])('reads %j', (text, clean) => {
    expect(cleanQuestion(text)).toBe(clean);
  });

  it.each(['', '   ', '\n\t', '\u0000', 'x'.repeat(MAX_QUESTION + 1)])('refuses %j', (text) => {
    expect(cleanQuestion(text)).toBeNull();
  });
});
