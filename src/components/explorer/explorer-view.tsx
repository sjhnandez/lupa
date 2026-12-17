'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { useRef, useState } from 'react';

import { listSort, withSort } from '@/core/edit-spec';
import { encodeSpec } from '@/core/encode';
import type { PeriodContext } from '@/core/period';
import type { QuerySpec } from '@/core/spec';
import { datasetFrom, DATASETS } from '@/data/catalog/datasets';
import type { QueryAnswer } from '@/server/answer-query';
import type { ExplorerCatalog } from '@/server/explorer-catalog';

import { AnswerSummary, preloadView } from './answer-summary';
import { answerKey, fetchAnswer, type AnswerRequest } from './fetch-answer';
import { FilterBar } from './filter-bar';
import { useTotals } from './totals';
import { useUrlState } from './use-url-state';
import { VIEW_PANEL_ID, ViewBar, viewTabId } from './view-bar';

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
  /** The dataset's local date, and the names its filters offer. */
  today: string;
  catalog: ExplorerCatalog;
};

const sameKey = (a: AnswerRequest, b: AnswerRequest) =>
  answerKey(a).join(' ') === answerKey(b).join(' ');

/**
 * The explorer (plan 4.5, 7.11). The URL holds what is asked; every change adds a step to the
 * browser's history, so Back returns to the view before. While an answer loads, the previous one
 * stays in place at 60% opacity.
 */
export function ExplorerView({ defaultSpec, initial, today, catalog }: ExplorerProps) {
  const t = useTranslations('Explorer');
  const locale = useLocale();
  const [url, setUrl] = useUrlState();
  const changedAt = useRef(0);

  const datasetId = datasetFrom(url.ds, locale);
  const dataset = DATASETS[datasetId];
  const spec = url.s ?? defaultSpec;
  const page = spec.view.kind === 'list' ? (url.page ?? 0) : 0;
  const request: AnswerRequest = { datasetId, spec, locale, page };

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

  const ctx: PeriodContext = { today, weekStart: dataset.weekStart };
  const labels = data && !isPlaceholderData ? data.interpretation.labels : null;

  // Names of merchants chosen in the search, until an answer brings them.
  const [chosenNames, setChosenNames] = useState<Record<string, string>>({});
  const merchantNames = { ...chosenNames, ...data?.merchantNames };

  const setSpec = (next: QuerySpec) => {
    const isDefault = encodeSpec(next) === encodeSpec(defaultSpec);
    const now = Date.now();
    const settled = now - changedAt.current >= SETTLE_MS;
    changedAt.current = now;
    preloadView(next.view.kind);
    setUrl({ s: isDefault ? null : next }, settled ? 'push' : 'replace');
  };

  const section = useRef<HTMLElement>(null);
  const retry = () => {
    // The button is about to go: keep the keyboard's place in the results.
    section.current?.focus();
    void refetch();
  };

  return (
    <div className="mt-8">
      <FilterBar
        spec={spec}
        onChange={setSpec}
        dataset={dataset}
        catalog={catalog}
        ctx={ctx}
        labels={labels}
        merchantNames={merchantNames}
        onMerchantNames={(names) => {
          setChosenNames((known) => ({ ...known, ...names }));
        }}
      />
      <ViewBar
        spec={spec}
        onChange={setSpec}
        ctx={ctx}
        parents={new Set(catalog.categories.filter((c) => c.parentId === null).map((c) => c.id))}
        comparedWith={labels?.view ?? null}
      />
      <section
        ref={section}
        tabIndex={-1}
        aria-label={t('results')}
        aria-busy={isFetching}
        className="mt-6"
      >
        <div id={VIEW_PANEL_ID} role="tabpanel" aria-labelledby={viewTabId(spec.view.kind)}>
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
              <AnswerSummary
                answer={data}
                dataset={dataset}
                sort={spec.view.kind === 'list' ? listSort(spec.view) : null}
                onSort={(by) => {
                  setSpec(withSort(spec, by));
                }}
                onPage={(to) => {
                  setUrl({ page: to }, 'push');
                }}
              />
            </div>
          ) : (
            <p>{t('loading')}</p>
          )}
        </div>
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
