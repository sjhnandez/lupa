import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { draw32, hashString, Stream } from './random';

describe('hashString', () => {
  it('is stable and spreads similar inputs apart', () => {
    expect(hashString('us|2026-12-13|base')).toBe(hashString('us|2026-12-13|base'));
    expect(hashString('us|2026-12-13|base')).not.toBe(hashString('us|2026-12-14|base'));
    expect(hashString('')).toBeGreaterThanOrEqual(0);
  });
});

describe('Stream', () => {
  it('is counter-based: the k-th value is built from draws 2k and 2k+1 of the seed alone', async () => {
    await fc.assert(
      fc.property(fc.integer({ min: 0, max: 2 ** 32 - 1 }), fc.nat(200), (seed, k) => {
        const stream = new Stream(seed);
        for (let i = 0; i < k; i += 1) stream.next();
        const high = draw32(seed, 2 * k) >>> 5;
        const low = draw32(seed, 2 * k + 1) >>> 6;
        expect(stream.next()).toBe((high * 2 ** 26 + low) / 2 ** 53);
      }),
    );
  });

  it('names streams by their parts', () => {
    expect(Stream.of('us', '2026-12-13', 'base').next()).toBe(
      Stream.of('us', '2026-12-13', 'base').next(),
    );
    expect(Stream.of('us', '2026-12-13', 'base').next()).not.toBe(
      Stream.of('co', '2026-12-13', 'base').next(),
    );
  });

  it('draws uniformly in [0, 1)', () => {
    const stream = Stream.of('uniform');
    const values = Array.from({ length: 20_000 }, () => stream.next());
    expect(Math.min(...values)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...values)).toBeLessThan(1);
    const mean = values.reduce((a, b) => a + b, 0) / values.length;
    expect(mean).toBeCloseTo(0.5, 1);
    const deciles = Array.from(
      { length: 10 },
      (_, d) => values.filter((v) => v >= d / 10 && v < (d + 1) / 10).length,
    );
    for (const count of deciles) expect(count).toBeGreaterThan(1700);
  });

  it('keeps int within its bounds and reaches both ends', () => {
    const stream = Stream.of('int');
    const values = new Set(Array.from({ length: 2000 }, () => stream.int(3, 7)));
    expect([...values].sort()).toEqual([3, 4, 5, 6, 7]);
  });

  it('draws Poisson counts with the right mean', () => {
    const stream = Stream.of('poisson');
    const values = Array.from({ length: 20_000 }, () => stream.poisson(0.7));
    expect(values.reduce((a, b) => a + b, 0) / values.length).toBeCloseTo(0.7, 1);
    expect(Math.min(...values)).toBe(0);
  });

  it('draws standard normals', () => {
    const stream = Stream.of('normal');
    const values = Array.from({ length: 20_000 }, () => stream.normal());
    const mean = values.reduce((a, b) => a + b, 0) / values.length;
    const variance = values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length;
    expect(mean).toBeCloseTo(0, 1);
    expect(variance).toBeCloseTo(1, 1);
  });

  it('picks by weight', () => {
    const stream = Stream.of('weighted');
    const counts = [0, 0, 0];
    for (let i = 0; i < 30_000; i += 1) {
      const index = stream.weighted([1, 2, 0]);
      counts[index] = (counts[index] ?? 0) + 1;
    }
    expect(counts[2]).toBe(0);
    expect((counts[1] ?? 0) / (counts[0] ?? 1)).toBeCloseTo(2, 0);
  });

  it('shuffles into a permutation', () => {
    const items = Array.from({ length: 50 }, (_, i) => i);
    const shuffled = Stream.of('shuffle').shuffle(items);
    expect(shuffled).not.toEqual(items);
    expect([...shuffled].sort((a, b) => a - b)).toEqual(items);
  });

  it('refuses to pick from an empty list', () => {
    expect(() => Stream.of('empty').pick([])).toThrow(/empty/);
  });
});
