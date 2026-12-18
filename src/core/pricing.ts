import type { ModelId, Trace } from '../ai-contract/types.ts';

/**
 * What a call to the Claude API costs (plan 7.9). The budget ledger settles at this price, so when in
 * doubt it errs on the expensive side. Checked against
 * https://platform.claude.com/docs/en/about-claude/pricing on 2026-12-17.
 */

/** USD per million tokens, which is the same number as micro-dollars per token. */
export type Rates = {
  input: number;
  output: number;
  cacheRead: number;
  /** Writes to the 5-minute cache. A trace doesn't tell them from 1-hour ones, which cost 2 × input. */
  cacheWrite: number;
};

/** A model may charge more for the whole request when its prompt is longer than `over` tokens. */
type Price = Rates & { long?: Rates & { over: number } };

export const PRICES: Record<ModelId, Price> = {
  'claude-haiku-5-5': {
    input: 0.1,
    output: 0.5,
    cacheRead: 0.01,
    cacheWrite: 0.125,
    long: { over: 100_000, input: 0.5, output: 2.5, cacheRead: 0.05, cacheWrite: 0.625 },
  },
  'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
};

/**
 * For a model that isn't in the table, such as the one a refused request falls back to: as much as the
 * dearest model on the page in each column.
 */
export const UNKNOWN_MODEL: Rates = { input: 10, output: 50, cacheRead: 1, cacheWrite: 12.5 };

export type Usage = Pick<
  Trace['calls'][number],
  'model' | 'inputTokens' | 'outputTokens' | 'cacheReadTokens' | 'cacheWriteTokens'
>;

/** Whether a model id has a price here, and so can be charged to the budget. */
export const isModelId = (model: string): model is ModelId => Object.hasOwn(PRICES, model);

function ratesFor({ model, inputTokens, cacheReadTokens, cacheWriteTokens }: Usage): Rates {
  if (!isModelId(model)) return UNKNOWN_MODEL;
  const price = PRICES[model];
  const prompt = inputTokens + cacheReadTokens + cacheWriteTokens;
  return price.long && prompt > price.long.over ? price.long : price;
}

/** The cost of some calls in USD, rounded up to a millionth: the ledger keeps six decimals. */
export function costUsd(calls: readonly Usage[]): number {
  const micros = calls.reduce((sum, call) => {
    const rates = ratesFor(call);
    return (
      sum +
      call.inputTokens * rates.input +
      call.outputTokens * rates.output +
      call.cacheReadTokens * rates.cacheRead +
      call.cacheWriteTokens * rates.cacheWrite
    );
  }, 0);
  // Three decimals are exact for these rates; what is past them is floating-point noise.
  return Math.ceil(Number(micros.toFixed(3))) / 1_000_000;
}
