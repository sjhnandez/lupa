import type { ModelId, Trace } from '../ai-contract/types.ts';

/**
 * What a call to the DeepSeek API costs (plan 7.9, ADR 0020). The budget ledger settles at this price, so
 * when in doubt it errs on the expensive side: these are the peak prices, whatever the hour. DeepSeek charges
 * half of them outside peak hours, but a trace doesn't say when a call was made. Checked against
 * https://api-docs.deepseek.com/quick_start/pricing on 2026-12-25.
 */

/** USD per million tokens, which is the same number as micro-dollars per token. */
export type Rates = {
  input: number;
  output: number;
  cacheRead: number;
  /** DeepSeek writes to its cache for the price of the input, and reports no such tokens. */
  cacheWrite: number;
};

export const PRICES: Record<ModelId, Rates> = {
  'deepseek-flash': { input: 0.3, output: 1.2, cacheRead: 0.006, cacheWrite: 0.3 },
  'deepseek-v4-pro': { input: 1.32, output: 3.96, cacheRead: 0.044, cacheWrite: 1.32 },
};

/** For a model that isn't in the table: as much as the dearest one that is, in each column. */
export const UNKNOWN_MODEL: Rates = PRICES['deepseek-v4-pro'];

export type Usage = Pick<
  Trace['calls'][number],
  'model' | 'inputTokens' | 'outputTokens' | 'cacheReadTokens' | 'cacheWriteTokens'
>;

/** Whether a model id has a price here, and so can be charged to the budget. */
export const isModelId = (model: string): model is ModelId => Object.hasOwn(PRICES, model);

/** The cost of some calls in USD, rounded up to a millionth: the ledger keeps six decimals. */
export function costUsd(calls: readonly Usage[]): number {
  const micros = calls.reduce((sum, call) => {
    const rates = isModelId(call.model) ? PRICES[call.model] : UNKNOWN_MODEL;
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
