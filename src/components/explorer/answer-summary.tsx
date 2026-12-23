import { useLocale, useTranslations } from 'next-intl';
import { lazy } from 'react';

import type { FormatDataset } from '@/core/format';
import { isEmpty } from '@/core/result';
import type { QueryAnswer } from '@/server/answer-query';

import { toneOf } from '../charts/change';

import { BreakdownFigure } from './breakdown-figure';
import { buttonClass } from './field';
import { LoadBoundary } from './load-boundary';
import { formatMeasure } from './measure';
import { StatTiles } from './stat-tiles';
import type { ListSort } from './transactions-table';

// Only the first view loads with the page (plan 7.12, 10.3).
const importers = {
  list: () => import('./transactions-table'),
  trend: () => import('./trend-figure'),
  compare: () => import('./compare-figure'),
};
const TransactionsTable = lazy(() =>
  importers.list().then((m) => ({ default: m.TransactionsTable })),
);
const TrendFigure = lazy(() => importers.trend().then((m) => ({ default: m.TrendFigure })));
const CompareFigure = lazy(() => importers.compare().then((m) => ({ default: m.CompareFigure })));

/** Starts loading a view's file while its answer is on the way. */
export function preloadView(kind: string): void {
  // A failure shows when the view is drawn (LoadBoundary).
  if (kind in importers) importers[kind as keyof typeof importers]().catch(() => undefined);
}

/** What to do about an answer with nothing in it: look at more days, or without the filters. */
export type WayOut = { kind: 'widen' | 'clear'; go: () => void };

/** An answer: what it is about, the figures every view has, and the view itself (plan 4.5, 7.12). */
// i18n-keys: Explorer.summary.widen, Explorer.summary.clear
export function AnswerSummary({
  answer,
  dataset,
  isPending,
  wayOut,
  sort,
  onSort,
  onPage,
}: {
  answer: QueryAnswer;
  dataset: FormatDataset;
  /** Another answer is on its way, and this one stands in for it. */
  isPending: boolean;
  /** Null when nothing is left to change. */
  wayOut: WayOut | null;
  /** A list's order, and what its table can ask for. */
  sort: ListSort | null;
  onSort: (by: ListSort['by']) => void;
  onPage: (page: number) => void;
}) {
  const t = useTranslations('Explorer.summary');
  const locale = useLocale();
  const { stats, view } = answer.result;
  const { sentence, labels } = answer.interpretation;

  return (
    <>
      <h2 className="text-lg font-medium">{sentence}</h2>
      {isEmpty(answer.result) ? (
        <>
          <p className="mt-4">{t('empty')}</p>
          {(wayOut || isPending) && (
            <button
              type="button"
              onClick={wayOut?.go}
              // While the next answer loads this one only keeps its place: the button is already the
              // next one's.
              className={`${buttonClass} mt-3 ${isPending ? 'invisible' : ''}`}
            >
              {t(wayOut?.kind ?? 'widen')}
            </button>
          )}
        </>
      ) : (
        <>
          <p className="mt-1 text-ink-secondary">{stats.days?.label}</p>
          {view.kind === 'total' && (
            <p className="mt-4 text-5xl font-semibold tracking-tight">
              {formatMeasure(view.value, view.unit, locale, dataset)}
            </p>
          )}
          <StatTiles answer={answer} dataset={dataset} />
          <div className="mt-6">
            {view.kind === 'breakdown' ? (
              // The page's first view. Its code is here already, and React may send what is inside a
              // boundary after the rest of the page.
              <BreakdownFigure view={view} title={labels.view} dataset={dataset} />
            ) : (
              <LoadBoundary key={view.kind}>
                {view.kind === 'trend' && (
                  <TrendFigure view={view} title={labels.view} dataset={dataset} />
                )}
                {view.kind === 'compare' && (
                  <CompareFigure
                    view={view}
                    title={labels.view}
                    dataset={dataset}
                    tone={
                      labels.metric !== null && view.unit === 'money'
                        ? (view.direction ?? toneOf(stats))
                        : 'neutral'
                    }
                  />
                )}
                {view.kind === 'list' && stats.days && (
                  <TransactionsTable
                    view={view}
                    days={stats.days}
                    caption={sentence}
                    dataset={dataset}
                    sort={sort}
                    isPending={isPending}
                    onSort={onSort}
                    onPage={onPage}
                  />
                )}
              </LoadBoundary>
            )}
          </div>
        </>
      )}
    </>
  );
}
