import type { ModelId } from '@/ai-contract/types';
import { PRICES } from '@/core/pricing';
import type { Caps } from '@/db/ai-budget';

type Env = Record<string, string | undefined>;

export type AiRoute = 'ask' | 'explain';

/** What a live call sets aside in the budget until its real cost is known (plan 7.8). */
export const RESERVE_USD: Record<AiRoute, number> = { ask: 0.03, explain: 0.02 };

/** The kill switch: no AI call unless `AI_ENABLED` is exactly `true`. */
export const aiEnabled = (env: Env = process.env) => env.AI_ENABLED === 'true';

/** What the environment says about live AI calls (plan 11.2). The key is ai-registry.ts's business. */
export type AiConfig = {
  enabled: boolean;
  models: Record<AiRoute, ModelId>;
  caps: Caps;
};

/** Until an eval report recommends others. */
const DEFAULT_MODEL: ModelId = 'claude-opus-5-5';

function model(env: Env, name: string): ModelId {
  const value = env[name] || DEFAULT_MODEL;
  // A model without a price can't be charged to the budget.
  if (Object.hasOwn(PRICES, value)) return value as ModelId;
  throw new Error(`${name} is not a model with a known price: ${value}`);
}

function usd(env: Env, name: string, fallback: number): number {
  const value = env[name];
  if (!value) return fallback;
  if (/^\d+(\.\d+)?$/.test(value)) return Number(value);
  throw new Error(`${name} is not an amount in USD: ${value}`);
}

/** Throws when a variable is set to something it can't be, so that a typo never lifts a limit. */
export function aiConfig(env: Env = process.env): AiConfig {
  return {
    enabled: aiEnabled(env),
    models: { ask: model(env, 'AI_MODEL_PARSE'), explain: model(env, 'AI_MODEL_EXPLAIN') },
    caps: {
      dayUsd: usd(env, 'AI_BUDGET_DAILY_USD', 0.5),
      monthUsd: usd(env, 'AI_BUDGET_MONTHLY_USD', 5),
    },
  };
}
