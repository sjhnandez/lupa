import { useEffect, useRef, useState, type RefObject } from 'react';

import type { QuerySpec } from '@/core/spec';
import type { DatasetId } from '@/data/catalog/types';
import type { Locale } from '@/i18n/routing';
import type { AnswerMeta } from '@/server/ai-meta';
import type { AskAnswer } from '@/server/ask';

import type { Failure } from './ask-client';

/** `stale`: the code that asks didn't load, as in a tab left open over a new deployment. */
export type AskFailure = Failure | { error: 'stale' };

export type AskState =
  | { status: 'idle' }
  | { status: 'asking'; question: string }
  | { status: 'failed'; question: string; failure: AskFailure }
  | { status: 'answered'; question: string; answer: AskAnswer };

/** Loads what a question needs. Also called ahead of time, when someone reaches for the box. */
export const loadAsking = () => Promise.all([import('./ask-client'), import('./turnstile')]);

/**
 * Asking a question (plan 7.8, 7.11): one at a time, so a new one takes back the one before. `onQuery`
 * hears of an answer that is a query, and the rest is for the interface to show.
 */
export function useAsk(
  {
    datasetId,
    locale,
    botCheck,
  }: { datasetId: DatasetId; locale: Locale; botCheck: RefObject<HTMLElement | null> },
  onQuery: (spec: QuerySpec, question: string, meta: AnswerMeta) => void,
) {
  const [state, setState] = useState<AskState>({ status: 'idle' });
  const current = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      current.current?.abort();
    },
    [],
  );

  const run = async (question: string, isExample: boolean, signal: AbortSignal) => {
    const loaded = await loadAsking().catch(() => null);
    if (!loaded) return { failure: { error: 'stale' } } as const;
    const [{ askQuestion }, { botToken }] = loaded;
    const ask = (token: string | undefined) =>
      askQuestion({ question, datasetId, locale, token }, signal);
    // A recorded example needs no bot check, so it is asked for without one and answers at once.
    const first = isExample ? await ask(undefined) : null;
    if (first && !('failure' in first && first.failure.error === 'bot_check_failed')) return first;
    const container = botCheck.current;
    return ask(container ? await botToken(container, { locale, signal }) : undefined);
  };

  const ask = async (question: string, isExample = false) => {
    current.current?.abort();
    const controller = new AbortController();
    current.current = controller;
    setState({ status: 'asking', question });
    try {
      const answer = await run(question, isExample, controller.signal);
      if (controller.signal.aborted) return;
      if ('failure' in answer) {
        setState({ status: 'failed', question, failure: answer.failure });
        return;
      }
      setState({ status: 'answered', question, answer });
      if (answer.outcome.kind === 'query') onQuery(answer.outcome.spec, question, answer.meta);
    } catch (error) {
      // Taken back by another question, or by leaving the page.
      if (!controller.signal.aborted) throw error;
    }
  };

  /** Forgets the question, and stops it if it is still on its way. */
  const reset = () => {
    current.current?.abort();
    setState({ status: 'idle' });
  };

  return { state, ask, reset };
}
