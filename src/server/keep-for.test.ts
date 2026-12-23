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
  const read = keepFor(1000, () => Promise.resolve(++loads));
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
  const read = keepFor(1000, () => new Promise((done) => setTimeout(done, 1500, 'late')));
  const first = read();
  await vi.advanceTimersByTimeAsync(1500);
  expect(await first).toEqual({ value: 'late', leftMs: 0 });
});

it("doesn't keep a failure", async () => {
  const load = vi.fn<() => Promise<string>>();
  load.mockRejectedValueOnce(new Error('asleep')).mockResolvedValueOnce('awake');
  const read = keepFor(1000, load);
  const [one, two] = await Promise.allSettled([read(), read()]);
  expect([one.status, two.status]).toEqual(['rejected', 'rejected']);
  expect(load).toHaveBeenCalledTimes(1);
  expect(await read()).toEqual({ value: 'awake', leftMs: 1000 });
});
