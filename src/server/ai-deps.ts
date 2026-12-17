import { after } from 'next/server';

import { sharedDb } from '@/db/client';

import { currentAi } from './ai-registry';
import { appClock } from './clock';
import type { AiDeps } from './live-call';
import { passesBotCheck } from './turnstile';

/** What the AI routes work with in the app. */
export const appDeps = (): AiDeps => ({
  db: sharedDb(),
  registered: currentAi(),
  clock: appClock(),
  botCheck: passesBotCheck,
  keepAlive: (work) => {
    after(work);
  },
});
