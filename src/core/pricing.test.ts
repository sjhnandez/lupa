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
  // Written out from DeepSeek's page, and not read from the table. The page has no price for cache writes.
  it.each([
    ['deepseek-flash', 0.3, 1.2, 0.006, 0.3],
    ['deepseek-v4-pro', 1.32, 3.96, 0.044, 1.32],
  ])(
    'charges %s what the pricing page says for peak hours',
    (model, input, output, cacheRead, cacheWrite) => {
      expect(costUsd([call(model, { inputTokens: MILLION })])).toBe(input);
      expect(costUsd([call(model, { outputTokens: MILLION })])).toBe(output);
      expect(costUsd([call(model, { cacheReadTokens: MILLION })])).toBe(cacheRead);
      expect(costUsd([call(model, { cacheWriteTokens: MILLION })])).toBe(cacheWrite);
    },
  );

  it('prices each call at the rates of its own model and adds them up', () => {
    const usage = { inputTokens: 500, outputTokens: 300, cacheReadTokens: 2000 };
    expect(costUsd([call('deepseek-flash', usage)])).toBe(0.000522);
    expect(costUsd([call('deepseek-v4-pro', usage)])).toBe(0.001936);
    expect(costUsd([call('deepseek-flash', usage), call('deepseek-v4-pro', usage)])).toBe(0.002458);
    expect(costUsd([])).toBe(0);
  });

  it('rounds up to a millionth, and only when there is something to round', () => {
    const flash = (inputTokens: number) => costUsd([call('deepseek-flash', { inputTokens })]);
    expect(flash(1)).toBe(0.000001);
    expect(flash(3)).toBe(0.000001);
    expect(flash(4)).toBe(0.000002);
    // Ten times 3 × 0.3 adds up to 9.000000000000002 in floating point.
    expect(
      costUsd(Array.from({ length: 10 }, () => call('deepseek-flash', { inputTokens: 3 }))),
    ).toBe(0.000009);
  });

  it('charges a model it does not know at least as much as any it does', () => {
    for (const model of ['deepseek-v5', 'toString', '']) {
      expect(costUsd([call(model, { inputTokens: MILLION })])).toBe(1.32);
      expect(costUsd([call(model, { outputTokens: MILLION })])).toBe(3.96);
      expect(costUsd([call(model, { cacheReadTokens: MILLION })])).toBe(0.044);
      expect(costUsd([call(model, { cacheWriteTokens: MILLION })])).toBe(1.32);
    }
    for (const rates of Object.values(PRICES)) {
      for (const kind of ['input', 'output', 'cacheRead', 'cacheWrite'] as const) {
        expect(UNKNOWN_MODEL[kind]).toBeGreaterThanOrEqual(rates[kind]);
      }
    }
  });

  it("costs nothing for the fake's calls, which use no tokens", () => {
    expect(costUsd([call('fake')])).toBe(0);
  });
});
