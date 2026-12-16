import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { within } from './within';

describe('within', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('gives the value, or the error, and leaves no timer behind', async () => {
    await expect(within(Promise.resolve('here'), 100)).resolves.toBe('here');
    await expect(within(Promise.reject(new Error('broken')), 100)).rejects.toThrow('broken');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('stops waiting at the limit, and a later failure goes unnoticed', async () => {
    let fail: (error: Error) => void = () => undefined;
    const slow = new Promise<string>((_, reject) => {
      fail = reject;
    });
    const result = expect(within(slow, 100)).rejects.toThrow('no answer in 100 ms');
    await vi.advanceTimersByTimeAsync(100);
    await result;
    fail(new Error('too late')); // an unhandled rejection would fail this run
  });
});
