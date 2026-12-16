import { describe, expect, it } from 'vitest';

import { percentile, summarize, timingTable } from './bench-lib';

const upTo = (n: number) => Array.from({ length: n }, (_, i) => n - i);

describe('percentile', () => {
  it.each([
    [50, 50],
    [95, 95],
    [99.5, 100],
    [100, 100],
    [0, 1],
  ])('takes p%d of 1 to 100 as %d, whatever the order', (p, expected) => {
    expect(percentile(upTo(100), p)).toBe(expected);
  });

  it('takes a value that was measured, not one in between', () => {
    expect(percentile([10, 20], 50)).toBe(10);
    expect(percentile([10, 20], 95)).toBe(20);
    expect(percentile([7], 95)).toBe(7);
  });

  it('refuses an empty list, which would pass any budget', () => {
    expect(() => percentile([], 95)).toThrow('No times');
  });
});

describe('timingTable', () => {
  it('has a row per view, in milliseconds with one decimal', () => {
    expect(timingTable([summarize('total', [1.26, 2, 3.04]), summarize('list', [5])])).toBe(
      [
        '| View | Requests | p50 (ms) | p95 (ms) | Max (ms) |',
        '| --- | ---: | ---: | ---: | ---: |',
        '| total | 3 | 2.0 | 3.0 | 3.0 |',
        '| list | 1 | 5.0 | 5.0 | 5.0 |',
      ].join('\n'),
    );
  });
});
