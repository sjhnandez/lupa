import { describe, expect, it } from 'vitest';

import { isBusy, loadLine, percentile, summarize, timingTable } from './bench-lib';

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

describe('isBusy', () => {
  it.each([
    [0, 16, false],
    [8, 16, false],
    [8.01, 16, true],
    [10.92, 16, true],
    [1.5, 2, true],
  ])('takes a load of %d on %d cores as busy: %s', (average, cores, busy) => {
    expect(isBusy({ average, cores })).toBe(busy);
  });
});

describe('loadLine', () => {
  it('gives the load with two decimals, and says nothing more on a quiet machine', () => {
    expect(loadLine('before', { average: 1.234, cores: 16 })).toBe(
      'Load average 1.23 on 16 cores before.',
    );
  });

  it('warns on a busy one', () => {
    expect(loadLine('after', { average: 9, cores: 16 })).toBe(
      'Load average 9.00 on 16 cores after. ⚠ The machine is busy: these timings may be noise.',
    );
  });
});
