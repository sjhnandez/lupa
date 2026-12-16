'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { useQueryStates } from 'nuqs';
import { useRef } from 'react';

import { encodeSpec } from '@/core/encode';
import type { Period, QuerySpec } from '@/core/spec';
import { datasetFrom, DATASETS } from '@/data/catalog/datasets';
import type { QueryAnswer } from '@/server/answer-query';

import { AnswerSummary } from './answer-summary';
import { answerKey, fetchAnswer, type AnswerRequest } from './fetch-answer';
import { PeriodSelect } from './period-select';
import { useTotals } from './totals';
import { urlParsers } from './url-state';

/** As long as the CDN keeps an answer (plan 7.7). */
const FRESH_MS = 60_000;

/**
 * Changes closer together than this are one step in the history. Some browsers change a select at every
 * arrow key, and Back should return to the view before, not walk through the list again.
 */
const SETTLE_MS = 1000;

export type ExplorerProps = {
  /** The view of a URL with no query. It depends on the date, which the server knows. */
  defaultSpec: QuerySpec;
  /** What the server already answered. Null if it couldn't: the browser then asks again. */
  initial: { request: AnswerRequest; answer: QueryAnswer; answeredAt: number } | null;
};

const sameKey = (a: AnswerRequest, b: AnswerRequest) =>
  answerKey(a).join(' ') === answerKey(b).join(' ');

/**
 * The explorer (plan 4.5, 7.11). The URL holds what is asked; every change adds a step to the
 * browser's history, so Back returns to the view before. While an answer loads, the previous one
 * stays in place at 60% opacity.
 */
export function ExplorerView({ defaultSpec, initial }: ExplorerProps) {
  const t = useTranslations('Explorer');
  const locale = useLocale();
  const [url, setUrl] = useQueryStates(urlParsers);
  const changedAt = useRef(0);

  const datasetId = datasetFrom(url.ds, locale);
  const dataset = DATASETS[datasetId];
  const spec = url.s ?? defaultSpec;
  const request: AnswerRequest = { datasetId, spec, locale };

  const { data, isPlaceholderData, isLoadingError, isFetching, refetch } = useQuery({
    queryKey: answerKey(request),
    queryFn: ({ signal }) => fetchAnswer(request, signal),
    ...(initial && sameKey(initial.request, request)
      ? { initialData: initial.answer, initialDataUpdatedAt: initial.answeredAt }
      : {}),
    placeholderData: keepPreviousData,
    // An answer that may lack the latest days is worth asking for again.
    staleTime: ({ state }) => (state.data?.upToDate === false ? 0 : FRESH_MS),
  });

  const totals = useTotals(data, dataset);

  const setPeriod = (period: Period) => {
    const next: QuerySpec = { ...spec, filters: { ...spec.filters, period } };
    const isDefault = encodeSpec(next) === encodeSpec(defaultSpec);
    const now = Date.now();
    const settled = now - changedAt.current >= SETTLE_MS;
    changedAt.current = now;
    void setUrl({ s: isDefault ? null : next }, { history: settled ? 'push' : 'replace' });
  };

  const section = useRef<HTMLElement>(null);
  const retry = () => {
    // The button is about to go: keep the keyboard's place in the results.
    section.current?.focus();
    void refetch();
  };

  return (
    <div className="mt-8">
      <PeriodSelect
        period={spec.filters.period}
        label={data && !isPlaceholderData ? data.interpretation.labels.period : t('period.another')}
        onChange={setPeriod}
      />
      <section
        ref={section}
        tabIndex={-1}
        aria-label={t('results')}
        aria-busy={isFetching}
        className="mt-6"
      >
        {isLoadingError ? (
          <div role="alert">
            <p>{t('error')}</p>
            <button
              type="button"
              onClick={retry}
              className="mt-3 min-h-10 rounded-md border border-control bg-card px-4 font-medium text-ink hover:underline"
            >
              {t('retry')}
            </button>
          </div>
        ) : data ? (
          <div
            className={`transition-opacity duration-150 ${isPlaceholderData ? 'opacity-60' : ''}`}
          >
            <AnswerSummary answer={data} dataset={dataset} />
          </div>
        ) : (
          <p>{t('loading')}</p>
        )}
      </section>
      {/* Screen readers announce this when it changes, not when the page opens. */}
      <p role="status" className="sr-only">
        {data &&
          t('updated', {
            summary:
              totals.map(({ label, value }) => `${label}: ${value}`).join('. ') ||
              t('summary.empty'),
          })}
      </p>
    </div>
  );
}
