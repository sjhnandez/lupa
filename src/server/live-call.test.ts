import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AiError } from '@/ai-contract/errors';
import type { Trace } from '@/ai-contract/types';
import type { Db } from '@/db/client';

import {
  callLimit,
  patience,
  readTrace,
  settle,
  traceIn,
  tryToCache,
  untilStopped,
} from './live-call';

// The guards themselves, and the budget, are in guards.int.test.ts and src/app/api/ai.int.test.ts.
const settleBudget = vi.hoisted(() => vi.fn());
vi.mock('@/db/ai-budget', () => ({ settleBudget, reserveBudget: vi.fn() }));

beforeEach(() => {
  vi.useFakeTimers();
  settleBudget.mockReset().mockResolvedValue(undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const never = new AbortController().signal;

describe('untilStopped', () => {
  it('gives what the work gives while nobody stops it', async () => {
    await expect(untilStopped(Promise.resolve('done'), never)).resolves.toBe('done');
    const error = new Error('broken');
    await expect(untilStopped(Promise.reject(error), never)).rejects.toBe(error);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(['before', 'after'])(
    'lets the work say what it used if it stops in time, for a signal that fires %s it starts',
    async (when) => {
      const controller = new AbortController();
      if (when === 'before') controller.abort();
      const work = Promise.withResolvers<string>();
      const result = untilStopped(work.promise, controller.signal, 100);
      controller.abort();
      await vi.advanceTimersByTimeAsync(99);
      work.resolve('just in time');
      await expect(result).resolves.toBe('just in time');
      expect(vi.getTimerCount()).toBe(0);
    },
  );

  it.each(['before', 'after'])(
    'gives up on work that goes on, for a signal that fires %s it starts',
    async (when) => {
      const controller = new AbortController();
      if (when === 'before') controller.abort();
      const work = new Promise<never>(() => undefined);
      const result = untilStopped(work, controller.signal, 100);
      const gaveUp = expect(result).rejects.toMatchObject({
        name: 'AiError',
        code: 'aborted',
        message: 'still running 100 ms after its signal',
      });
      controller.abort();
      await vi.advanceTimersByTimeAsync(100);
      await gaveUp;
    },
  );

  it('waits two seconds unless told otherwise', async () => {
    const result = untilStopped(new Promise<never>(() => undefined), AbortSignal.abort());
    const settled = vi.fn();
    result.catch(settled);
    await vi.advanceTimersByTimeAsync(1999);
    expect(settled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(settled).toHaveBeenCalledOnce();
  });
});

describe('patience', () => {
  it('runs out once, however often it is asked to wait', async () => {
    const controller = new AbortController();
    const { wait, end } = patience(controller.signal, 100);
    await vi.advanceTimersByTimeAsync(1000);
    await expect(wait(Promise.resolve(1))).resolves.toBe(1);
    controller.abort();
    await vi.advanceTimersByTimeAsync(60);
    await expect(wait(Promise.resolve(2))).resolves.toBe(2);
    await vi.advanceTimersByTimeAsync(60);
    // Nobody was waiting when it ran out. The next one hears it at once.
    const late = new Promise<never>(() => undefined);
    await expect(wait(late)).rejects.toMatchObject({ code: 'aborted' });
    end();
    expect(vi.getTimerCount()).toBe(0);
  });
});

it('waits as long as it takes while the signal has not fired', async () => {
  const { wait, end } = patience(never, 100);
  const work = Promise.withResolvers<string>();
  const result = wait(work.promise);
  await vi.advanceTimersByTimeAsync(1000);
  work.resolve('slow, and nobody stopped it');
  await expect(result).resolves.toBe('slow, and nobody stopped it');
  end();
});

it('may run out while nobody waits, which is no fault', async () => {
  const unhandled = vi.fn();
  process.on('unhandledRejection', unhandled);
  const { end } = patience(AbortSignal.abort(), 100);
  await vi.advanceTimersByTimeAsync(100);
  vi.useRealTimers();
  // Node tells of a rejection that nobody caught before the next turn of its loop.
  await new Promise((done) => setImmediate(done));
  process.off('unhandledRejection', unhandled);
  expect(unhandled).not.toHaveBeenCalled();
  end();
});

it('leaves nothing behind on a signal that never fired', () => {
  const { signal } = new AbortController();
  const remove = vi.spyOn(signal, 'removeEventListener');
  const add = vi.spyOn(signal, 'addEventListener');
  const { end } = patience(signal, 100);
  end();
  const [type, listener] = add.mock.calls[0] ?? [];
  expect(remove).toHaveBeenCalledExactlyOnceWith(type, listener);
});

describe('callLimit', () => {
  // AbortSignal.timeout has a clock of its own, which fake timers don't move.
  beforeEach(() => {
    vi.useRealTimers();
  });
  const passed = (signal: AbortSignal) =>
    new Promise((resolve) => {
      signal.addEventListener('abort', resolve);
    });

  it('fires when the visitor leaves', () => {
    const visitor = new AbortController();
    const { signal, codeFor, codeForNothing } = callLimit('ask', visitor.signal);
    expect(signal.aborted).toBe(false);
    expect(codeForNothing()).toBe('invalid_output');
    visitor.abort();
    expect(signal.aborted).toBe(true);
    // Whatever the module made of it: nothing went wrong.
    expect(codeFor(new AiError('aborted'))).toBe('aborted');
    expect(codeFor(new AiError('upstream'))).toBe('aborted');
    expect(codeFor(new Error('socket closed'))).toBe('aborted');
    expect(codeForNothing()).toBe('aborted');
    expect(console.error).not.toHaveBeenCalled();
  });

  it('fires when the time is up', async () => {
    const { signal, codeFor, codeForNothing } = callLimit('ask', never, 5);
    await passed(signal);
    expect(codeForNothing()).toBe('timeout');
    expect(codeFor(new AiError('aborted'))).toBe('timeout');
    expect(codeFor(new Error('socket closed'))).toBe('timeout');
    // It failed for a reason of its own.
    expect(codeFor(new AiError('refused'))).toBe('refused');
    expect(console.error).not.toHaveBeenCalled();
  });

  it.each([
    ['ask', 15_000],
    ['explain', 30_000],
  ] as const)('gives %s %i ms', (route, ms) => {
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    callLimit(route, never);
    expect(timeout).toHaveBeenCalledExactlyOnceWith(ms);
  });

  it('logs what is wrong with the module or the API, and nothing else', () => {
    const { codeFor } = callLimit('explain', never);
    expect(codeFor(new AiError('overloaded'))).toBe('overloaded');
    expect(console.error).not.toHaveBeenCalled();
    expect(codeFor(new AiError('upstream', 'HTTP 500'))).toBe('upstream');
    expect(console.error).toHaveBeenLastCalledWith('api/explain: HTTP 500');
    expect(codeFor(new AiError('aborted', 'for no reason'))).toBe('upstream');
    expect(console.error).toHaveBeenLastCalledWith(
      'api/explain: the AI module failed: for no reason',
    );
    expect(codeFor('a string')).toBe('upstream');
    expect(console.error).toHaveBeenLastCalledWith('api/explain: the AI module failed: a string');
  });
});

describe('settle', () => {
  const db = {} as unknown as Db;
  const reservation = { day: '2026-12-17', month: '2026-12', usd: 0.03 };
  const trace: Trace = {
    calls: [
      {
        model: 'claude-haiku-5-5',
        inputTokens: 10_000,
        outputTokens: 1000,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        latencyMs: 1,
        stopReason: 'end_turn',
      },
    ],
    toolCalls: [],
    repairs: 0,
  };

  it('counts what the calls cost', async () => {
    expect(await settle(db, reservation, trace)).toBe(0.0015);
    expect(settleBudget).toHaveBeenCalledExactlyOnceWith(db, reservation, 0.0015);
  });

  it('counts nothing when the trace says that nothing was called', async () => {
    expect(await settle(db, reservation, { ...trace, calls: [] })).toBe(0);
  });

  it('counts everything set aside when there is no trace', async () => {
    expect(await settle(db, reservation, undefined)).toBe(0.03);
    expect(settleBudget).toHaveBeenCalledExactlyOnceWith(db, reservation, 0.03);
  });

  it('leaves the reservation to the cron when it can not be settled', async () => {
    settleBudget.mockRejectedValue(new Error('connection lost'));
    expect(await settle(db, reservation, trace)).toBe(0.0015);
    expect(console.error).toHaveBeenCalledExactlyOnceWith(
      "A reservation wasn't settled: connection lost",
    );
  });

  it('believes only a trace that it can read', () => {
    expect(readTrace(trace)).toEqual(trace);
    expect(readTrace(undefined)).toBeUndefined();
    expect(readTrace({ ...trace, repairs: -1 })).toBeUndefined();
  });

  it('finds the trace on what a module returned, whatever else it is', () => {
    expect(traceIn({ outcome: 'anything', trace })).toEqual(trace);
    expect(traceIn({ trace: { ...trace, repairs: -1 } })).toBeUndefined();
    expect(traceIn({ outcome: 'no trace' })).toBeUndefined();
    for (const value of [null, undefined, 'trace', 42, [trace]]) {
      expect(traceIn(value)).toBeUndefined();
    }
  });
});

describe('tryToCache', () => {
  it('never throws, and says what went wrong', async () => {
    await expect(tryToCache(Promise.resolve())).resolves.toBeUndefined();
    expect(console.error).not.toHaveBeenCalled();
    await expect(tryToCache(Promise.reject(new Error('disk full')))).resolves.toBeUndefined();
    expect(console.error).toHaveBeenCalledExactlyOnceWith("An answer wasn't cached: disk full");
  });
});
