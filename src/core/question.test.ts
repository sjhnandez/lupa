import { describe, expect, it } from 'vitest';

import { cleanQuestion, MAX_QUESTION, normalizeQuestion } from './question';

describe('cleanQuestion', () => {
  it.each([
    ['How much on coffee?', 'How much on coffee?'],
    ['  ¿Cuánto gasté?\n', '¿Cuánto gasté?'],
    ['café', 'café'],
    ['one\u0000two\tthree', 'one two three'],
    ['two\r\nlines', 'two lines'],
    ['x'.repeat(MAX_QUESTION), 'x'.repeat(MAX_QUESTION)],
    [` ${'x'.repeat(MAX_QUESTION)} `, 'x'.repeat(MAX_QUESTION)],
  ])('reads %j', (text, clean) => {
    expect(cleanQuestion(text)).toBe(clean);
  });

  it.each(['', '   ', '\n\t', '\u0000', 'x'.repeat(MAX_QUESTION + 1)])('refuses %j', (text) => {
    expect(cleanQuestion(text)).toBeNull();
  });
});

describe('normalizeQuestion', () => {
  it.each([
    ['¿Cuánto gasté en café?', 'cuanto gaste en cafe'],
    ['  CUANTO   gaste en cafe!! ', 'cuanto gaste en cafe'],
    ['Rides over $20 since August.', 'rides over $20 since august'],
    ['$1.200 o más', '$1.200 o mas'],
    ['"H-E-B" last month', 'h-e-b" last month'],
    ['más del 50%', 'mas del 50%'],
    ['Purchases over 50€', 'purchases over 50€'],
    ['¿Cuánto pago en Disney+?', 'cuanto pago en disney+'],
    ['#slow Coffee', '#slow coffee'],
    ['How much did I spend on 🍕?', 'how much did i spend on 🍕'],
    ['☕', '☕'],
    ['🍺🍺 this month!', '🍺🍺 this month'],
    ['... #slow', '#slow'],
    ['¿?', ''],
  ])('makes %j into %j', (question, key) => {
    expect(normalizeQuestion(question)).toBe(key);
    expect(normalizeQuestion(key)).toBe(key);
  });
});
