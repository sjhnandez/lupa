'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode, type Ref } from 'react';

import { MAX_QUESTION } from '@/core/question';

import { buttonClass, controlClass, fieldLabelClass } from '../explorer/field';

import { AI_OFF_ID, ASK_FORM_ID, EXAMPLE } from './ids';
import { loadAsking } from './use-ask';

/** What the server tells the ask bar. */
export type AskSetup = {
  /** False with the kill switch on, or without an AI to call. */
  enabled: boolean;
  /** The example questions of this dataset in this language, to know one when it is typed. */
  examples: readonly string[];
};

const KEYS_ID = 'ask-keys';

const isMac = () => /Mac|iPhone|iPad/.test(navigator.userAgent);

/** Where the hint on the keys has no room, below Tailwind's `sm`. Few phones have any keys. */
const NARROW = '(width < 40rem)';
const onWidth = (change: () => void) => {
  const media = matchMedia(NARROW);
  media.addEventListener('change', change);
  return () => {
    media.removeEventListener('change', change);
  };
};

/**
 * The question box (plan 4.2, 4.5). It is in the page's HTML, and what asking needs loads when someone
 * reaches for it. The examples below it are the server's (`AskExamples`): each is a button of this form.
 * The focus stays in the box after a question, for the next one.
 *
 * The form takes an action, not an onSubmit: until the page is hydrated, React's HTML gives it an action
 * that goes nowhere, where a plain form would reload the page with the question as its only parameter.
 */
export function AskBar({
  setup: { enabled, examples },
  question,
  isAsking,
  onAsk,
  submit,
  botCheck,
  below,
  children,
}: {
  setup: AskSetup;
  /** The last question, from the URL. */
  question: string | null;
  isAsking: boolean;
  onAsk: (question: string, isExample: boolean) => void;
  /** The button that asks, which says when it is asking. */
  submit: Ref<HTMLButtonElement>;
  /** Where the bot check shows if it needs the visitor. */
  botCheck: Ref<HTMLDivElement>;
  /** The examples and the notes on the AI, drawn by the server. */
  below: ReactNode;
  /** What came of the question, when that isn't a view, or a note on the bot check. */
  children?: ReactNode;
}) {
  const t = useTranslations('Ask');
  const root = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  // The box holds what was typed: React resets a form's uncontrolled fields after its action.
  const [text, setText] = useState(question ?? '');
  // Back and Forward change the question, and so do the examples.
  const [shownQuestion, setShownQuestion] = useState(question);
  if (question !== shownQuestion) {
    setShownQuestion(question);
    setText(question ?? '');
  }
  const keys = useSyncExternalStore(
    onWidth,
    () => (matchMedia(NARROW).matches ? null : isMac() ? '⌘K' : 'Ctrl K'),
    () => 'Ctrl K',
  );

  // With the AI off the box can't take the focus, so the browser keeps the keys.
  useEffect(() => {
    if (!enabled) return;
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
  }, [enabled]);

  // Reaching for any of it, the box or an example, starts loading what asking needs. If that fails, asking
  // tries again and says so.
  useEffect(() => {
    const reach = () => {
      loadAsking().catch(() => undefined);
    };
    const bar = root.current;
    bar?.addEventListener('pointerover', reach, { once: true });
    bar?.addEventListener('focusin', reach, { once: true });
    return () => {
      bar?.removeEventListener('pointerover', reach);
      bar?.removeEventListener('focusin', reach);
    };
  }, []);

  return (
    <div ref={root} className="mb-8">
      <form
        id={ASK_FORM_ID}
        action={(data) => {
          // An example sends itself as the value of the button pressed.
          const example = data.get(EXAMPLE);
          const asked = (typeof example === 'string' ? example : text).trim();
          if (typeof example === 'string') setText(example);
          if (asked !== '') onAsk(asked, examples.includes(asked));
        }}
      >
        <div className="flex flex-wrap items-baseline justify-between gap-x-4">
          <label htmlFor={`${ASK_FORM_ID}-q`} className={fieldLabelClass}>
            {t('label')}
          </label>
          {enabled && keys !== null && (
            <span id={KEYS_ID} className="hidden text-sm text-ink-secondary sm:inline">
              {t('shortcut', { keys })}
            </span>
          )}
        </div>
        <div className="mt-1 flex gap-2">
          <input
            ref={input}
            id={`${ASK_FORM_ID}-q`}
            type="text"
            name="q"
            value={text}
            onChange={(event) => {
              setText(event.target.value);
            }}
            maxLength={MAX_QUESTION}
            autoComplete="off"
            enterKeyHint="send"
            disabled={!enabled}
            aria-describedby={!enabled ? AI_OFF_ID : keys === null ? undefined : KEYS_ID}
            className={`${controlClass} min-w-0 flex-1 disabled:bg-transparent`}
          />
          <button
            ref={submit}
            type="submit"
            disabled={!enabled}
            className={`${buttonClass} disabled:text-ink-secondary disabled:no-underline`}
          >
            {isAsking ? t('asking') : t('button')}
          </button>
        </div>
      </form>
      {children}
      <div ref={botCheck} className="mt-2 empty:hidden" />
      {below}
    </div>
  );
}
