import { useTranslations } from 'next-intl';

import { AI_MARK_ID, AI_OFF_ID, ASK_FORM_ID, EXAMPLE } from './ids';

const CHIPS = 6;

/**
 * What the ask bar shows below the box (plan 4.2, 4.5, 4.6): six examples, the twelve behind "More
 * examples", and the notes on the AI. The server draws all of it, so none of it adds to the page's
 * JavaScript (plan 10.3): each example submits the ask form, which reads the question from the button.
 */
export function AskExamples({
  examples,
  enabled,
  demo,
}: {
  /** The example questions of this dataset in this language. The first ones show as chips. */
  examples: readonly string[];
  /** False with the kill switch on, or without an AI to call. */
  enabled: boolean;
  /** Answers come from the fake (plan 7.10). */
  demo: boolean;
}) {
  const t = useTranslations('Ask');

  const chip = (example: string) => (
    <li key={example}>
      <button
        type="submit"
        form={ASK_FORM_ID}
        name={EXAMPLE}
        value={example}
        disabled={!enabled}
        className="min-h-8 rounded-2xl border border-control bg-card px-3 py-1 text-start text-sm text-ink hover:underline disabled:text-ink-secondary disabled:no-underline"
      >
        {example}
      </button>
    </li>
  );

  return (
    <>
      {!enabled && (
        <p id={AI_OFF_ID} className="mt-2">
          {t('failure.ai_disabled')}
        </p>
      )}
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
      <span id={AI_MARK_ID} hidden>
        {t('marked')}
      </span>
    </>
  );
}
