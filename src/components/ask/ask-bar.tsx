'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useSyncExternalStore, type ReactNode, type Ref } from 'react';

import { MAX_QUESTION } from '@/core/question';

import { buttonClass, controlClass, fieldLabelClass } from '../explorer/field';

/** What the server tells the ask bar. */
export type AskSetup = {
  /** False with the kill switch on, or without an AI to call. */
  enabled: boolean;
  /** Answers come from the fake (plan 7.10). */
  demo: boolean;
  /** The example questions of this dataset in this language. The first ones show as chips. */
  examples: readonly string[];
};

const CHIPS = 6;

const isMac = () => /Mac|iPhone|iPad/.test(navigator.userAgent);
const never = () => () => undefined;

/**
 * The question box with its examples (plan 4.2, 4.5). It is in the page's HTML, and what asking needs loads
 * when someone reaches for it. The focus stays in the box after a question, for the next one.
 */
export function AskBar({
  setup: { enabled, demo, examples },
  question,
  isAsking,
  onAsk,
  onReach,
  botCheck,
  children,
}: {
  setup: AskSetup;
  /** The last question, from the URL. */
  question: string | null;
  isAsking: boolean;
  onAsk: (question: string, isExample: boolean) => void;
  /** Someone is about to ask. */
  onReach: () => void;
  /** Where the bot check shows if it needs the visitor. */
  botCheck: Ref<HTMLDivElement>;
  /** What came of the question, when that isn't a view. */
  children?: ReactNode;
}) {
  const t = useTranslations('Ask');
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const keys = useSyncExternalStore(
    never,
    () => (isMac() ? '⌘K' : 'Ctrl K'),
    () => 'Ctrl K',
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const held = isMac() ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
      if (event.key.toLowerCase() !== 'k' || !held || event.altKey || event.shiftKey) return;
      event.preventDefault(); // or the browser would go to its own search
      input.current?.focus();
      input.current?.select();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  // Back and Forward change the question, and so do the examples. Typing doesn't go through here.
  useEffect(() => {
    if (input.current) input.current.value = question ?? '';
  }, [question]);

  const chip = (example: string) => (
    <li key={example}>
      <button
        type="button"
        disabled={!enabled}
        onPointerEnter={onReach}
        onClick={() => {
          if (input.current) input.current.value = example;
          onAsk(example, true);
        }}
        className="min-h-8 rounded-2xl border border-control bg-card px-3 py-1 text-start text-sm text-ink hover:underline disabled:text-ink-secondary disabled:no-underline"
      >
        {example}
      </button>
    </li>
  );

  return (
    <div className="mb-8">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const typed = input.current?.value.trim() ?? '';
          if (typed !== '') onAsk(typed, examples.includes(typed));
        }}
      >
        <div className="flex flex-wrap items-baseline justify-between gap-x-4">
          <label htmlFor={id} className={fieldLabelClass}>
            {t('label')}
          </label>
          <span id={`${id}-keys`} className="hidden text-sm text-ink-secondary sm:inline">
            {t('shortcut', { keys })}
          </span>
        </div>
        <div className="mt-1 flex gap-2">
          <input
            ref={input}
            id={id}
            type="text"
            name="q"
            defaultValue={question ?? ''}
            maxLength={MAX_QUESTION}
            autoComplete="off"
            enterKeyHint="send"
            disabled={!enabled}
            aria-describedby={enabled ? `${id}-keys` : `${id}-off`}
            onFocus={onReach}
            className={`${controlClass} min-w-0 flex-1`}
          />
          <button type="submit" disabled={!enabled} className={buttonClass}>
            {isAsking ? t('asking') : t('button')}
          </button>
        </div>
      </form>
      {!enabled && (
        <p id={`${id}-off`} className="mt-2">
          {t('failure.ai_disabled')}
        </p>
      )}
      <div ref={botCheck} className="mt-2 empty:hidden" />
      {children}
      <ul aria-label={t('examples')} className="mt-3 flex flex-wrap gap-2">
        {examples.slice(0, CHIPS).map(chip)}
      </ul>
      {examples.length > CHIPS && (
        <details className="mt-2">
          <summary className="inline-block min-h-6 cursor-pointer text-sm font-medium">
            {t('more')}
          </summary>
          <ul aria-label={t('more')} className="mt-2 flex flex-wrap gap-2">
            {examples.map(chip)}
          </ul>
        </details>
      )}
      {demo && (
        <p className="mt-3 inline-block rounded border border-control px-2 py-0.5 text-sm">
          {t('demo')}
        </p>
      )}
    </div>
  );
}
