/**
 * The generator's random source (plan 6.4, ADR 0003): counter-based, so the n-th draw of a stream
 * depends only on the stream's seed and n. A stream is named by (dataset, date, purpose), so a
 * day's rows never depend on which other days were generated, or in what order.
 */

/** FNV-1a over UTF-16 code units, finished with murmur3's fmix32. */
export function hashString(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
  }
  return fmix32(hash >>> 0);
}

function fmix32(value: number): number {
  let h = value;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** The counter-th 32-bit value of the stream with this seed. */
export function draw32(seed: number, counter: number): number {
  const mixed = fmix32((seed ^ Math.imul(counter + 1, 0x9e3779b9)) >>> 0);
  return fmix32((mixed + seed) >>> 0);
}

export class Stream {
  private readonly seed: number;
  private counter = 0;

  constructor(seed: number) {
    this.seed = seed;
  }

  /** A stream named by its parts, joined with `|`. */
  static of(...parts: (string | number)[]): Stream {
    return new Stream(hashString(parts.join('|')));
  }

  /** Uniform in [0, 1), with 53 bits from two draws. */
  next(): number {
    const high = draw32(this.seed, this.counter) >>> 5; // 27 bits
    const low = draw32(this.seed, this.counter + 1) >>> 6; // 26 bits
    this.counter += 2;
    return (high * 67_108_864 + low) / 9_007_199_254_740_992;
  }

  /** An integer in [min, max], both inclusive. */
  int(min: number, max: number): number {
    return min + Math.floor(this.next() * (max - min + 1));
  }

  chance(probability: number): boolean {
    return this.next() < probability;
  }

  pick<T>(items: readonly T[]): T {
    const item = items[Math.floor(this.next() * items.length)];
    if (item === undefined) throw new Error('pick from an empty list');
    return item;
  }

  /** An index chosen with probability proportional to its weight. */
  weighted(weights: readonly number[]): number {
    const total = weights.reduce((sum, w) => sum + w, 0);
    let target = this.next() * total;
    for (let i = 0; i < weights.length; i += 1) {
      target -= weights[i] ?? 0;
      if (target < 0) return i;
    }
    return weights.length - 1;
  }

  /** Standard normal, by Box–Muller. */
  normal(): number {
    const u = 1 - this.next(); // (0, 1]
    const v = this.next();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }

  /** Poisson with mean `lambda` (Knuth; the generator's means are small). */
  poisson(lambda: number): number {
    const limit = Math.exp(-lambda);
    let count = 0;
    let product = this.next();
    while (product > limit) {
      count += 1;
      product *= this.next();
    }
    return count;
  }

  /** A shuffled copy (Fisher–Yates). */
  shuffle<T>(items: readonly T[]): T[] {
    const copy = [...items];
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = this.int(0, i);
      // Both indices are in range, so neither read is missing. `must` would refuse a T that may
      // itself be undefined, so this is the one place a cast says what is true.
      // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- in range
      [copy[i], copy[j]] = [copy[j] as T, copy[i] as T];
    }
    return copy;
  }
}
