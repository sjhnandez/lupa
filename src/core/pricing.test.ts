import { describe, expect, it } from 'vitest';

import { costUsd, PRICES, UNKNOWN_MODEL, type Usage } from './pricing';

const call = (model: string, usage: Partial<Usage> = {}): Usage => ({
  model,
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  ...usage,
});
const MILLION = 1_000_000;

describe('costUsd', () => {
  // Written out from Anthropic's page, and not read from the table.
  it.each([
    ['claude-sonnet-5-5', 2, 10, 0.1, 2.5],
    ['claude-opus-5-5', 4, 20, 0.2, 5],
    // A million tokens is a long prompt, so these are Haiku's higher prices.
    ['claude-haiku-5-5', 0.5, 0.5, 0.05, 0.625],
  ])('charges %s what the pricing page says', (model, input, output, cacheRead, cacheWrite) => {
    expect(costUsd([call(model, { inputTokens: MILLION })])).toBe(input);
    expect(costUsd([call(model, { outputTokens: MILLION })])).toBe(output);
    expect(costUsd([call(model, { cacheReadTokens: MILLION })])).toBe(cacheRead);
    expect(costUsd([call(model, { cacheWriteTokens: MILLION })])).toBe(cacheWrite);
  });

  it('charges Haiku five times as much once the prompt passes 100,000 tokens', () => {
    const haiku = (usage: Partial<Usage>) => costUsd([call('claude-haiku-5-5', usage)]);
    expect(haiku({ inputTokens: 100_000, outputTokens: 1000 })).toBe(0.0105);
    expect(haiku({ inputTokens: 100_001, outputTokens: 1000 })).toBe(0.052501);
    // Cached tokens are part of the prompt; the answer isn't.
    expect(haiku({ cacheReadTokens: 100_000 })).toBe(0.001);
    expect(haiku({ cacheReadTokens: 100_000, inputTokens: 1000 })).toBe(0.0055);
    expect(haiku({ cacheWriteTokens: 100_000, inputTokens: 1000 })).toBe(0.063);
    expect(haiku({ inputTokens: 1000, outputTokens: 200_000 })).toBe(0.1001);
  });

  it('prices each call on its own and adds them up', () => {
    const long = call('claude-haiku-5-5', { inputTokens: 60_000 });
    // Together they pass the threshold, but each is a request of its own.
    expect(costUsd([long, long])).toBe(0.012);
    expect(
      costUsd([
        call('claude-opus-5-5', { inputTokens: 3000, outputTokens: 200, cacheWriteTokens: 2000 }),
        call('claude-opus-5-5', { inputTokens: 500, outputTokens: 300, cacheReadTokens: 2000 }),
      ]),
    ).toBe(0.0344);
    expect(costUsd([])).toBe(0);
  });

  it('rounds up to a millionth, and only when there is something to round', () => {
    const haiku = (inputTokens: number) => costUsd([call('claude-haiku-5-5', { inputTokens })]);
    expect(haiku(1)).toBe(0.000001);
    expect(haiku(10)).toBe(0.000001);
    expect(haiku(11)).toBe(0.000002);
    // 0.1 × 3 is 0.30000000000000004 in floating point.
    expect(
      costUsd(Array.from({ length: 10 }, () => call('claude-haiku-5-5', { inputTokens: 3 }))),
    ).toBe(0.000003);
  });

  it('charges a model it does not know at least as much as any it does', () => {
    for (const model of ['claude-opus-4-8', 'toString', '']) {
      expect(costUsd([call(model, { inputTokens: MILLION })])).toBe(10);
      expect(costUsd([call(model, { outputTokens: MILLION })])).toBe(50);
      expect(costUsd([call(model, { cacheReadTokens: MILLION })])).toBe(1);
      expect(costUsd([call(model, { cacheWriteTokens: MILLION })])).toBe(12.5);
    }
    for (const price of Object.values(PRICES)) {
      for (const rates of [price, price.long ?? price]) {
        for (const kind of ['input', 'output', 'cacheRead', 'cacheWrite'] as const) {
          expect(UNKNOWN_MODEL[kind]).toBeGreaterThanOrEqual(rates[kind]);
        }
      }
    }
  });

  it("costs nothing for the fake's calls, which use no tokens", () => {
    expect(costUsd([call('fake')])).toBe(0);
  });
});
