'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { lazy, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';

import { listSort, widened, withoutFilters, withSort } from '@/core/edit-spec';
import { encodeSpec } from '@/core/encode';
import { isEmpty } from '@/core/result';
import type { PeriodContext } from '@/core/period';
import type { QuerySpec } from '@/core/spec';
import { datasetFrom, DATASETS } from '@/data/catalog/datasets';
import type { DatasetId } from '@/data/catalog/types';
import type { AnswerMeta } from '@/server/ai-meta';
import type { QueryAnswer } from '@/server/answer-query';
import type { ExplorerCatalog } from '@/server/explorer-catalog';

import { AskBar, type AskSetup } from '../ask/ask-bar';
import { RESULTS_ID } from '../ask/ids';
import { useAsk } from '../ask/use-ask';

import { AiMarks, marksFor } from './ai-mark';
import { preloadView, type WayOut } from './answer-summary';
import { answerKey, fetchAnswer, type AnswerRequest } from './fetch-answer';
import { FilterBar } from './filter-bar';
import { LoadBoundary } from './load-boundary';
import { Results } from './results';
import { useSpokenAnswer } from './totals';
import { useUrlState } from './use-url-state';
import { VIEW_PANEL_ID, ViewBar, viewTabId } from './view-bar';

// The page opens without these (plan 10.3).
const AskOutcome = lazy(() =>
  import('../ask/ask-outcome').then((m) => ({ default: m.AskOutcome })),
);
const AnswerDetails = lazy(() =>
  import('../ask/answer-details').then((m) => ({ default: m.AnswerDetails })),
);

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
  ask: AskSetup;
  /** What the ask bar shows below the box, drawn by the server (`AskExamples`). */
  askBelow: ReactNode;
};

/** A query that came from a question, what answering it took, and which of the page's answers it is, from 1. */
type FromAi = { spec: QuerySpec; question: string; meta: AnswerMeta; number: number };
/** Questions are kept by dataset, since one can be asked of each. */
const askedKey = (datasetId: DatasetId, question: string) => `${datasetId}\n${question}`;

const never = () => () => undefined;
/** False in the server's HTML and until React takes over. */
const useHasMounted = () =>
  useSyncExternalStore(
    never,
    () => true,
    () => false,
  );

const sameKey = (a: AnswerRequest, b: AnswerRequest) =>
  answerKey(a).join(' ') === answerKey(b).join(' ');

/**
 * The explorer (plan 4.5, 7.11). The URL holds what is asked; every change adds a step to the
 * browser's history, so Back returns to the view before. While an answer loads, the previous one
 * stays in place at 60% opacity.
 */
export function ExplorerView({
  defaultSpec,
  initial,
  today,
  catalog,
  ask: setup,
  askBelow,
}: ExplorerProps) {
  const t = useTranslations('Explorer');
  const asking = useTranslations('Ask');
  const locale = useLocale();
  const [url, setUrl] = useUrlState();
  const changedAt = useRef(0);
  const hasMounted = useHasMounted();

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

  const spoken = useSpokenAnswer(data, dataset);

  const ctx: PeriodContext = { today, weekStart: dataset.weekStart };
  const labels = data && !isPlaceholderData ? data.interpretation.labels : null;

  // Names of merchants chosen in the search, until an answer brings them.
  const [chosenNames, setChosenNames] = useState<Record<string, string>>({});
  const merchantNames = { ...chosenNames, ...data?.merchantNames };

  /** `isStep`: a step of its own in the history, however soon after the last change. */
  const setSpec = (next: QuerySpec, isStep = false) => {
    const isDefault = encodeSpec(next) === encodeSpec(defaultSpec);
    const now = Date.now();
    const settled = isStep || now - changedAt.current >= SETTLE_MS;
    changedAt.current = isStep ? 0 : now;
    preloadView(next.view.kind);
    setUrl({ s: isDefault ? null : next }, settled ? 'push' : 'replace');
  };

  // What came of each question asked on this page: the AI's answer, or the option chosen when it offered
  // some. The view shown finds its own by the question in the URL, also after Back and Forward.
  const [answers, setAnswers] = useState<ReadonlyMap<string, FromAi>>(new Map());
  const botCheck = useRef<HTMLDivElement>(null);
  const applyAi = (chosen: QuerySpec, question: string, meta: AnswerMeta) => {
    setAnswers((known) => {
      const number = 1 + Math.max(0, ...[...known.values()].map((answer) => answer.number));
      return new Map(known).set(askedKey(datasetId, question), {
        spec: chosen,
        question,
        meta,
        number,
      });
    });
    changedAt.current = 0;
    preloadView(chosen.view.kind);
    setUrl({ s: chosen, q: question }, 'push');
  };
  const { state: asked, ask, reset } = useAsk({ datasetId, locale, botCheck }, applyAi);
  const answeredByAi = url.q === null ? null : (answers.get(askedKey(datasetId, url.q)) ?? null);
  const marks = marksFor(answeredByAi?.spec ?? null, spec);

  /**
   * What a screen reader hears of the answer. Each has an element of its own, since a text that reads like the
   * one before it is announced only if it is new.
   */
  const updated = data && !isPlaceholderData && (
    <span key={`${answerKey(request).join(' ')} ${answeredByAi?.number ?? 0}`}>
      {t('updated', { summary: spoken })}
    </span>
  );

  const askButton = useRef<HTMLButtonElement>(null);
  const section = useRef<HTMLElement>(null);
  /** For a button that its own answer takes away: the keyboard keeps its place. */
  const stayInResults = () => section.current?.focus();

  const wider = widened(spec, ctx);
  const without = withoutFilters(spec, ctx);
  const next = wider ?? without;
  const wayOut: WayOut | null =
    encodeSpec(next) === encodeSpec(spec)
      ? null
      : {
          kind: wider ? 'widen' : 'clear',
          go: () => {
            setSpec(next, true);
            stayInResults();
          },
        };

  return (
    <AiMarks value={marks}>
      <div className="mt-8">
        <AskBar
          setup={setup}
          question={url.q}
          isAsking={asked.status === 'asking'}
          onAsk={(question, isExample) => {
            void ask(question, isExample);
          }}
          submit={askButton}
          botCheck={botCheck}
          below={askBelow}
        >
          {asked.status !== 'idle' && (asked.status !== 'asking' || asked.needsVisitor) && (
            <LoadBoundary>
              <AskOutcome
                state={asked}
                dataset={dataset}
                onRetry={() => {
                  // It goes away with the notice. The one that asks says how that is going.
                  askButton.current?.focus();
                  void ask(asked.question);
                }}
                onChoose={(chosen, meta) => {
                  reset();
                  applyAi(chosen, asked.question, meta);
                  stayInResults();
                }}
              />
            </LoadBoundary>
          )}
        </AskBar>
        <FilterBar
          spec={spec}
          onChange={setSpec}
          dataset={dataset}
          catalog={catalog}
          ctx={ctx}
          labels={labels}
          merchantNames={merchantNames}
          updated={updated}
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
          id={RESULTS_ID}
          tabIndex={-1}
          aria-label={t('results')}
          aria-busy={isFetching}
          className="mt-6"
        >
          <div id={VIEW_PANEL_ID} role="tabpanel" aria-labelledby={viewTabId(spec.view.kind)}>
            <Results
              answer={data}
              hasFailed={isLoadingError}
              onRetry={() => {
                void refetch();
                stayInResults();
              }}
              dataset={dataset}
              isPending={isPlaceholderData}
              wayOut={isPlaceholderData ? null : wayOut}
              sort={spec.view.kind === 'list' ? listSort(spec.view) : null}
              onSort={(by) => {
                setSpec(withSort(spec, by));
              }}
              onPage={(to) => {
                setUrl({ page: to }, 'push');
              }}
            />
          </div>
          {data && !isPlaceholderData && hasMounted && (
            // Below the results, nothing says it is loading; if its file is gone, it offers to reload.
            <LoadBoundary whileLoading={null}>
              <AnswerDetails
                key={`${datasetId} ${encodeSpec(spec)}`}
                spec={spec}
                sql={data.sql}
                asked={answeredByAi}
                canExplain={setup.enabled && !isEmpty(data.result)}
                dataset={dataset}
              />
            </LoadBoundary>
          )}
        </section>
        {/* Screen readers announce these when they change, not when the page opens. */}
        <p role="status" className="sr-only">
          {asked.status === 'asking' && !asked.needsVisitor && asking('asking')}
        </p>
        <p role="status" className="sr-only">
          {updated}
        </p>
      </div>
    </AiMarks>
  );
}
