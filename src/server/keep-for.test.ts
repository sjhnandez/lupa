import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { keepFor } from './keep-for';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

it('loads once for everyone who asks, until the time is up', async () => {
  let loads = 0;
  const read = keepFor(1000, () => Promise.resolve(++loads), 5000);
  expect(await Promise.all([read(), read()])).toEqual([
    { value: 1, leftMs: 1000 },
    { value: 1, leftMs: 1000 },
  ]);
  vi.advanceTimersByTime(999);
  expect(await read()).toEqual({ value: 1, leftMs: 1 });
  vi.advanceTimersByTime(1);
  expect(await read()).toEqual({ value: 2, leftMs: 1000 });
});

it('says that nothing is left when loading took longer than the value is kept', async () => {
  const read = keepFor(1000, () => new Promise((done) => setTimeout(done, 1500, 'late')), 5000);
  const first = read();
  await vi.advanceTimersByTimeAsync(1500);
  expect(await first).toEqual({ value: 'late', leftMs: 0 });
});

it("doesn't keep a failure", async () => {
  const load = vi.fn<() => Promise<string>>();
  load.mockRejectedValueOnce(new Error('asleep')).mockResolvedValueOnce('awake');
  const read = keepFor(1000, load, 5000);
  const [one, two] = await Promise.allSettled([read(), read()]);
  expect([one.status, two.status]).toEqual(['rejected', 'rejected']);
  expect(load).toHaveBeenCalledTimes(1);
  expect(await read()).toEqual({ value: 'awake', leftMs: 1000 });
});

it('gives up on a load that never ends, and loads again for the next one who asks', async () => {
  const load = vi.fn<() => Promise<string>>();
  load.mockReturnValueOnce(new Promise(() => undefined)).mockResolvedValueOnce('back');
  const read = keepFor(60_000, load, 5000);
  const first = expect(read()).rejects.toThrow('no answer in 5000 ms');
  await vi.advanceTimersByTimeAsync(5000);
  await first;
  expect((await read()).value).toBe('back');
});

it('keeps the newer value when an older load fails late', async () => {
  const slow = Promise.withResolvers<string>();
  const load = vi.fn<() => Promise<string>>();
  load.mockReturnValueOnce(slow.promise).mockResolvedValueOnce('newer');
  const read = keepFor(1000, load, 5000);
  const first = expect(read()).rejects.toThrow('too late');
  vi.advanceTimersByTime(1000);
  expect((await read()).value).toBe('newer');
  slow.reject(new Error('too late'));
  await first;
  expect((await read()).value).toBe('newer');
  expect(load).toHaveBeenCalledTimes(2);
});
