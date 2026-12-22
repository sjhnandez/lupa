import { describe, expect, it } from 'vitest';

import { must } from './must';

describe('must', () => {
  it('returns a value that is there, falsy ones included', () => {
    expect(must('a', 'letter')).toBe('a');
    expect(must(0, 'index')).toBe(0);
    expect(must(null, 'reference')).toBeNull();
  });

  it('fails loudly, naming what was missing', () => {
    const items: string[] = [];
    expect(() => must(items[0], 'the first merchant')).toThrow('Missing the first merchant.');
  });
});
