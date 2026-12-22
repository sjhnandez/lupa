'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';

import type { QuerySpec } from '@/core/spec';
import type { Dataset } from '@/data/catalog/types';

import { buttonClass } from '../explorer/field';

import { Failed } from './ask-notice';
import { loadAsking, type AskFailure } from './use-ask';

/** What Escape closes before it stops an explanation: a filter's panel, the phone's sheet, a chart's tooltip. */
const ESCAPE_CLOSES =
  'dialog[open], [aria-haspopup="dialog"][aria-expanded="true"], [data-escape-closes]';

type State =
  | { status: 'idle' | 'stopped' | 'unverified' }
  | { status: 'writing'; text: string }
  | { status: 'done'; text: string }
  | { status: 'failed'; failure: AskFailure };

/**
 * A short explanation of the view, written by the AI as the visitor watches (plan 4.2, 4.6). It is the only
 * text of the model's that anyone sees, and it stays only once its numbers are checked: one that is stopped
 * halfway goes away. Screen readers hear the finished text, never the words as they come.
 *
 * Give it the view as its `key`, so that another view starts without one.
 */
export function ExplainPanel({ spec, dataset }: { spec: QuerySpec; dataset: Dataset }) {
  const t = useTranslations('Ask.explain');
  const locale = useLocale();
  const [state, setState] = useState<State>({ status: 'idle' });
  const botCheck = useRef<HTMLDivElement>(null);
  const current = useRef<AbortController | null>(null);
  const writing = state.status === 'writing';

  useEffect(
    () => () => {
      current.current?.abort();
    },
    [],
  );

  const stop = () => {
    current.current?.abort();
    setState({ status: 'stopped' });
  };
  useEffect(() => {
    if (!writing) return;
    // Before anything else hears the key, while what it closes is still open: then Escape is for that.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !document.querySelector(ESCAPE_CLOSES)) stop();
    };
    window.addEventListener('keydown', onKeyDown, { capture: true });
    return () => {
      window.removeEventListener('keydown', onKeyDown, { capture: true });
    };
  }, [writing]);

  const run = async (signal: AbortSignal): Promise<State> => {
    const loaded = await loadAsking().catch(() => null);
    if (!loaded) return { status: 'failed', failure: { error: 'stale' } };
    const { explainView, botToken } = loaded;
    const container = botCheck.current;
    const token = container ? await botToken(container, { locale, signal }) : undefined;
    let text = '';
    const last = await explainView(
      { spec, datasetId: dataset.id, locale, token },
      (more) => {
        text += more;
        if (!signal.aborted) setState({ status: 'writing', text });
      },
      signal,
    );
    if ('failure' in last) return { status: 'failed', failure: last.failure };
    return last.verified ? { status: 'done', text: last.text } : { status: 'unverified' };
  };

  const start = async () => {
    current.current?.abort();
    const controller = new AbortController();
    current.current = controller;
    setState({ status: 'writing', text: '' });
    try {
      const next = await run(controller.signal);
      if (!controller.signal.aborted) setState(next);
    } catch {
      // A fault of ours mustn't leave the button on Stop for ever.
      if (!controller.signal.aborted)
        setState({ status: 'failed', failure: { error: 'ai_failed' } });
    }
  };

  return (
    <div className="mt-6">
      {/* One button throughout, so that the keyboard keeps its place. */}
      <button
        type="button"
        onClick={() => {
          if (writing) stop();
          else void start();
        }}
        className={buttonClass}
      >
        {t(writing ? 'stop' : state.status === 'idle' ? 'start' : 'again')}
      </button>
      <div ref={botCheck} className="mt-2 empty:hidden" />
      {writing && <p className="mt-3 max-w-prose">{state.text || t('working')}</p>}
      {/* i18n-keys: Ask.explain.start, Ask.explain.stop, Ask.explain.again */}
      {/* i18n-keys: Ask.explain.stopped, Ask.explain.unverified */}
      {/* There from the first press on, while the words come, so that the finished text is announced. */}
      {state.status !== 'idle' && (
        <div role="status" aria-label={t('title')} className="mt-3 max-w-prose empty:hidden">
          {state.status === 'done' && <p>{state.text}</p>}
          {(state.status === 'stopped' || state.status === 'unverified') && (
            <p>{t(state.status)}</p>
          )}
        </div>
      )}
      {state.status === 'failed' && <Failed failure={state.failure} />}
    </div>
  );
}
