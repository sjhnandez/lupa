import { createAi } from '@/ai';
import { createFakeAi } from '@/ai-contract/fake';
import type { AiModule, CreateAi } from '@/ai-contract/types';

type Env = Record<string, string | undefined>;

/**
 * Why there is no AI to call: `no_key`, the real module without its key; `fake`, the fake where only the
 * real one may answer. The stub in src/ai/ counts as the fake, since it is one.
 */
export type AiOff = 'no_key' | 'fake';

export type Registered = { ai: AiModule } | { off: AiOff };

/**
 * The AI module of this deployment (plan 7.9): the fake when `AI_IMPL=fake`, and the maintainer's
 * otherwise. Production never serves the fake. The kill switch and the budget are separate.
 */
export function registeredAi(env: Env = process.env, create: CreateAi = createAi): Registered {
  const wantsFake = env.AI_IMPL === 'fake';
  const apiKey = env.ANTHROPIC_API_KEY ?? '';
  if (!wantsFake && apiKey === '') return { off: 'no_key' };
  const ai = wantsFake ? createFakeAi({ apiKey: '' }) : create({ apiKey });
  const isFake = ai.version.startsWith('fake');
  return isFake && env.VERCEL_ENV === 'production' ? { off: 'fake' } : { ai };
}

export type AiStatus = { implementation: 'fake' | 'real'; configured: boolean };

/** For /api/health: which module this deployment asks for, and whether it has one to call. */
export function aiStatus(env: Env = process.env, create: CreateAi = createAi): AiStatus {
  return {
    implementation: env.AI_IMPL === 'fake' ? 'fake' : 'real',
    configured: 'ai' in registeredAi(env, create),
  };
}
