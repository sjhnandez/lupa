'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useRef } from 'react';

import type { ClarifyDimension, UnsupportedReason } from '@/ai-contract/types';
import type { QuerySpec } from '@/core/spec';
import type { Dataset } from '@/data/catalog/types';

import { buttonClass } from '../explorer/field';
import { PanelStatus } from '../explorer/filter-menu';

import type { AskFailure } from './use-ask';

/**
 * What the visitor reads when a question doesn't become a view (plan 4.6). Every text is fixed: the model
 * never writes any of it. It loads with the first question.
 */

/** A question that was understood but isn't one Lupa answers. */
export function Unsupported({ reason, dataset }: { reason: UnsupportedReason; dataset: Dataset }) {
  // i18n-keys: Ask.unsupported.off_topic, Ask.unsupported.action_request
  // i18n-keys: Ask.unsupported.unavailable_data, Ask.unsupported.other_currency, Ask.unsupported.unsafe
  const t = useTranslations('Ask.unsupported');
  return (
    <p role="alert" className="mt-3">
      {t(reason, { currency: dataset.currency })}
    </p>
  );
}

/** Above the bot check when it needs the visitor: its box appears without a word (WCAG 4.1.3). */
export function BotCheckNote() {
  const t = useTranslations('Ask');
  return (
    <p role="alert" className="mt-3">
      {t('botCheck')}
    </p>
  );
}

/** Failures that asking the same again can get past. */
const PASSING: readonly AskFailure['error'][] = [
  'bot_check_failed',
  'ai_busy',
  'ai_timeout',
  'ai_failed',
  'offline',
];

export function Failed({
  failure,
  onRetry,
}: {
  failure: AskFailure;
  /** Left out where a button of its own already tries again. */
  onRetry?: () => void;
}) {
  // i18n-keys: Ask.failure.ai_disabled, Ask.failure.bot_check_failed, Ask.failure.ai_busy
  // i18n-keys: Ask.failure.ai_refused, Ask.failure.invalid_output, Ask.failure.ai_failed
  // i18n-keys: Ask.failure.offline, Ask.failure.no_data
  const t = useTranslations('Ask');
  const locale = useLocale();
  if (failure.error === 'stale') return <PanelStatus failed />;

  const text = () => {
    switch (failure.error) {
      case 'rate_limited': {
        // The visitor's own clock: this is about when to come back, not about the data.
        const time = new Intl.DateTimeFormat(locale, {
          weekday: 'long',
          hour: 'numeric',
          minute: '2-digit',
        }).format(new Date(failure.resetsAt));
        return failure.scope === 'visitor'
          ? t('failure.your_limit', { time })
          : t('failure.shared_limit', { time });
      }
      case 'budget_exhausted':
        return failure.period === 'day' ? t('failure.budget_day') : t('failure.budget_month');
      case 'ai_busy':
      case 'ai_timeout':
        return t('failure.ai_busy');
      case 'ai_failed':
      case 'aborted':
        return t('failure.ai_failed');
      case 'ai_disabled':
      case 'no_data':
      case 'bot_check_failed':
      case 'ai_refused':
      case 'invalid_output':
      case 'offline':
        return t(`failure.${failure.error}`);
    }
  };
  return (
    <div role="alert" className="mt-3">
      <p>{text()}</p>
      {onRetry && PASSING.includes(failure.error) && (
        <button type="button" onClick={onRetry} className={`${buttonClass} mt-2`}>
          {t('retry')}
        </button>
      )}
    </div>
  );
}

export type ClarifyOption = { spec: QuerySpec; label: string };

/** A question that could mean a few things. The focus moves to it, since it needs an answer (plan 7.11). */
export function Clarify({
  dimension,
  options,
  onChoose,
}: {
  dimension: ClarifyDimension;
  options: readonly ClarifyOption[];
  onChoose: (spec: QuerySpec) => void;
}) {
  // i18n-keys: Ask.clarify.merchant, Ask.clarify.amount, Ask.clarify.account, Ask.clarify.period
  // i18n-keys: Ask.clarify.category
  const t = useTranslations('Ask.clarify');
  const question = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    question.current?.focus();
  }, []);
  return (
    <div className="mt-3">
      <p ref={question} tabIndex={-1} className="font-medium">
        {t(dimension)}
      </p>
      <ul className="mt-2 flex flex-wrap gap-2">
        {options.map(({ spec, label }) => (
          <li key={label}>
            <button
              type="button"
              onClick={() => {
                onChoose(spec);
              }}
              className={buttonClass}
            >
              {label}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
