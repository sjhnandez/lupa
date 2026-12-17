import { useTranslations } from 'next-intl';
import type { ComponentProps } from 'react';

import type { QueryAnswer } from '@/server/answer-query';

import { AnswerSummary } from './answer-summary';
import { buttonClass } from './field';

/**
 * What the explorer found (plan 4.6, 7.11), in one of its states. While an answer loads, the one before
 * stays in its place, dimmed: "Loading…" shows only when there is none. An answer on screen also
 * outlasts a failure to refresh it, so the error shows only when there is nothing for the query.
 */
export function Results({
  answer,
  hasFailed,
  onRetry,
  ...shown
}: Omit<ComponentProps<typeof AnswerSummary>, 'answer'> & {
  answer: QueryAnswer | undefined;
  hasFailed: boolean;
  onRetry: () => void;
}) {
  const t = useTranslations('Explorer');
  if (hasFailed) {
    return (
      <div role="alert">
        <p>{t('error')}</p>
        <button type="button" onClick={onRetry} className={`${buttonClass} mt-3`}>
          {t('retry')}
        </button>
      </div>
    );
  }
  if (!answer) return <p>{t('loading')}</p>;
  return (
    <div className={`transition-opacity duration-150 ${shown.isPending ? 'opacity-60' : ''}`}>
      <AnswerSummary answer={answer} {...shown} />
    </div>
  );
}
