import { createAi } from '@/ai';
import { createFakeAi } from '@/ai-contract/fake';
import type { AiModule, CreateAi } from '@/ai-contract/types';

import { aiEnabled } from './ai-config';
import { reasonFor } from '@/db/reason';

type Env = Record<string, string | undefined>;

/**
 * Why there is no AI to call: `no_key`, the real module without its key; `fake`, the fake where only the
 * real one may answer; `failed`, a module that can't be created. The stub in src/ai/ counts as the fake,
 * since it is one.
 */
export type AiOff = 'no_key' | 'fake' | 'failed';

export type Registered = { ai: AiModule } | { off: AiOff };

/**
 * The AI module of this deployment (plan 7.9): the fake when `AI_IMPL=fake`, and the maintainer's
 * otherwise. Production never serves the fake. The kill switch and the budget are separate.
 */
export function registeredAi(env: Env = process.env, create: CreateAi = createAi): Registered {
  const wantsFake = env.AI_IMPL === 'fake';
  const apiKey = env.ANTHROPIC_API_KEY ?? '';
  if (!wantsFake && apiKey === '') return { off: 'no_key' };
  let ai: AiModule;
  try {
    ai = wantsFake ? createFakeAi({ apiKey: '' }, { wordMs: fakeWordMs(env) }) : create({ apiKey });
  } catch (error) {
    // The explorer works without the AI, so this only switches the AI off.
    console.error(`The AI module can't be created: ${reasonFor(error)}`);
    return { off: 'failed' };
  }
  const isFake = ai.version.startsWith('fake');
  return isFake && env.VERCEL_ENV === 'production' ? { off: 'fake' } : { ai };
}

/** `AI_FAKE_WORD_MS`: how slowly the fake writes an explanation, in whole milliseconds (e2e tests set it). */
function fakeWordMs(env: Env): number | undefined {
  const value = env.AI_FAKE_WORD_MS;
  return value && /^\d{1,4}$/.test(value) ? Number(value) : undefined;
}

let current: Registered | undefined;

/** This process's module, created once. */
export function currentAi(): Registered {
  return (current ??= registeredAi());
}

export type AiStatus = { implementation: 'fake' | 'real'; configured: boolean; enabled: boolean };

/**
 * For /api/health: which module this deployment asks for, whether it has one to call, and whether the
 * kill switch lets it.
 */
export function aiStatus(registered = currentAi(), env: Env = process.env): AiStatus {
  return {
    implementation: env.AI_IMPL === 'fake' ? 'fake' : 'real',
    configured: 'ai' in registered,
    enabled: aiEnabled(env),
  };
}
