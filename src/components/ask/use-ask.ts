import { useEffect, useRef, useState, type RefObject } from 'react';

import type { QuerySpec } from '@/core/spec';
import type { DatasetId } from '@/data/catalog/types';
import type { Locale } from '@/i18n/routing';
import type { AnswerMeta } from '@/server/ai-meta';
import type { AskAnswer } from '@/server/ask';

import { loadMarks } from '../explorer/ai-mark';

import type { Failure } from './ask-client';

/** `stale`: the code that asks didn't load, as in a tab left open over a new deployment. */
export type AskFailure = Failure | { error: 'stale' };

export type AskState =
  | { status: 'idle' }
  /** `needsVisitor`: the bot check is waiting for a click. */
  | { status: 'asking'; question: string; needsVisitor: boolean }
  | { status: 'failed'; question: string; failure: AskFailure }
  | { status: 'answered'; question: string; answer: AskAnswer };

const IDLE: AskState = { status: 'idle' };

/**
 * Loads what a question needs, and what marks the controls it sets. Also called ahead of time, when someone
 * reaches for the box.
 */
export const loadAsking = () =>
  Promise.all([import('./ask-client'), loadMarks()]).then(([client]) => client);

/**
 * Asking a question (plan 7.8, 7.11): one at a time, so a new one takes back the one before. `onQuery`
 * hears of an answer that is a query, and the rest is for the interface to show.
 *
 * A question belongs to the dataset it was asked about. Switching to the other stops it, and what came of it
 * goes, since its choices and its merchants are of the first.
 */
export function useAsk(
  {
    datasetId,
    locale,
    botCheck,
  }: { datasetId: DatasetId; locale: Locale; botCheck: RefObject<HTMLElement | null> },
  onQuery: (spec: QuerySpec, question: string, meta: AnswerMeta) => void,
) {
  const [asked, setAsked] = useState<{ datasetId: DatasetId; state: AskState }>({
    datasetId,
    state: IDLE,
  });
  const current = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      current.current?.abort();
    },
    [datasetId],
  );

  const ask = async (question: string, isExample = false) => {
    current.current?.abort();
    const controller = new AbortController();
    current.current = controller;
    const show = (state: AskState) => {
      setAsked({ datasetId, state });
    };
    show({ status: 'asking', question, needsVisitor: false });
    try {
      const client = await loadAsking().catch(() => null);
      const answer = client
        ? await client.askChecked(
            { question, isExample, datasetId, locale },
            botCheck.current,
            controller.signal,
            (needsVisitor) => {
              if (!controller.signal.aborted) show({ status: 'asking', question, needsVisitor });
            },
          )
        : ({ failure: { error: 'stale' } } as const);
      if (controller.signal.aborted) return;
      if ('failure' in answer) {
        show({ status: 'failed', question, failure: answer.failure });
        return;
      }
      show({ status: 'answered', question, answer });
      if (answer.outcome.kind === 'query') onQuery(answer.outcome.spec, question, answer.meta);
    } catch {
      // Taken back by another question, by the other dataset, or by leaving the page; or a fault of ours,
      // which mustn't leave the bar asking for ever.
      if (!controller.signal.aborted)
        show({ status: 'failed', question, failure: { error: 'ai_failed' } });
    }
  };

  /** Forgets the question, and stops it if it is still on its way. */
  const reset = () => {
    current.current?.abort();
    setAsked({ datasetId, state: IDLE });
  };

  return { state: asked.datasetId === datasetId ? asked.state : IDLE, ask, reset };
}
