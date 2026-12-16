type Env = Record<string, string | undefined>;

export type AiConfig = { implementation: 'fake' | 'real'; configured: boolean };

/**
 * Which AI module this deployment is set up for, and whether it could be called (plan 7.9): the
 * real one needs a key, and the fake never serves production. Reports only that a key exists. The
 * kill switch and the budget are separate (M3).
 */
export function aiConfig(env: Env = process.env): AiConfig {
  if (env.AI_IMPL === 'fake') {
    return { implementation: 'fake', configured: env.VERCEL_ENV !== 'production' };
  }
  return { implementation: 'real', configured: Boolean(env.ANTHROPIC_API_KEY) };
}
