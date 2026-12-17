'use client';

import { useLocale, useTranslations } from 'next-intl';
import { Fragment, useId, useRef, useState } from 'react';

import {
  formatBucket,
  formatCount,
  formatMoney,
  formatShortDate,
  type FormatDataset,
} from '@/core/format';
import type { DateRange } from '@/core/period';
import { PAGE_SIZE } from '@/core/query';
import type { ViewResult } from '@/core/result';
import type { View } from '@/core/spec';

import { buttonClass } from './field';

export type ListView = Extract<ViewResult, { kind: 'list' }>;
export type ListSort = NonNullable<Extract<View, { kind: 'list' }>['sort']>;

const COLUMNS = ['date', 'merchant', 'category', 'account', 'amount'] as const;
/** Below 640 px these move into each row's details. */
const ON_PHONES = new Set<string>(['date', 'merchant', 'amount']);

/** The transactions, sorted from their headers and 50 to a page (plan 4.5, 7.12). */
export function TransactionsTable({
  view,
  days,
  caption,
  dataset,
  isPending,
  sort,
  onSort,
  onPage,
}: {
  view: ListView;
  /** What the whole list covers: a phone's short dates have the year when this crosses one. */
  days: DateRange;
  caption: string;
  dataset: FormatDataset;
  /** These rows stand in for others on their way, so their pages lead nowhere. */
  isPending: boolean;
  sort: ListSort | null;
  onSort: (by: ListSort['by']) => void;
  onPage: (page: number) => void;
}) {
  // i18n-keys: Explorer.list.date, Explorer.list.merchant, Explorer.list.category
  // i18n-keys: Explorer.list.account, Explorer.list.amount
  const t = useTranslations('Explorer.list');
  const locale = useLocale();
  const id = useId();
  const top = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const { rows, page, pages } = view;
  const crossesYear = days.from.slice(0, 4) !== days.to.slice(0, 4);

  const turnTo = (to: number) => {
    if (isPending || to < 0 || to >= pages) return;
    onPage(to);
    // Reading goes on from the top of the new page.
    top.current?.focus({ preventScroll: true });
    top.current?.scrollIntoView({ block: 'start' });
  };
  const toggle = (row: string) => {
    const next = new Set(open);
    if (!next.delete(row)) next.add(row);
    setOpen(next);
  };

  if (rows.length === 0) {
    return (
      // The same element as the list's, so the focus stays when the first page takes its place.
      <div ref={top} tabIndex={-1} role="group" aria-label={caption} className="scroll-mt-4">
        <p>{t('noSuchPage')}</p>
        <button
          type="button"
          onClick={() => {
            turnTo(0);
          }}
          className={`${buttonClass} mt-3`}
        >
          {t('first')}
        </button>
      </div>
    );
  }

  return (
    <div ref={top} tabIndex={-1} role="group" aria-label={caption} className="scroll-mt-4">
      <table className="w-full text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-control">
            {COLUMNS.map((column) => {
              const by = column === 'category' || column === 'account' ? null : column;
              const dir = by !== null && sort?.by === by ? sort.dir : null;
              return (
                <th
                  key={column}
                  scope="col"
                  aria-sort={dir === null ? undefined : dir === 'asc' ? 'ascending' : 'descending'}
                  className={`font-medium text-ink-secondary ${
                    column === 'amount' ? 'text-end' : 'pe-3 text-start sm:pe-4'
                  } ${ON_PHONES.has(column) ? '' : 'hidden sm:table-cell'}`}
                >
                  {by === null ? (
                    t(column)
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        onSort(by);
                      }}
                      className="inline-flex min-h-10 items-center gap-1 rounded hover:underline"
                    >
                      {t(column)}
                      <SortArrow dir={dir} />
                    </button>
                  )}
                </th>
              );
            })}
            <th scope="col" className="w-10 sm:hidden">
              <span className="sr-only">{t('details')}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const isOpen = open.has(row.id);
            const details = `${id}-${row.id}`;
            const date = formatShortDate(row.postedOn, locale, dataset);
            return (
              <Fragment key={row.id}>
                <tr className={`border-hairline align-top ${isOpen ? 'sm:border-b' : 'border-b'}`}>
                  <td
                    className={`py-2 pe-3 sm:pe-4 sm:whitespace-nowrap ${crossesYear ? '' : 'whitespace-nowrap'}`}
                  >
                    <span className="sm:hidden">
                      {formatBucket(row.postedOn, 'day', days, locale, dataset)}
                    </span>
                    <span className="hidden sm:inline">{date}</span>
                  </td>
                  <td className="py-2 pe-3 wrap-anywhere sm:pe-4">
                    {row.merchant}
                    <span className="hidden text-xs text-ink-secondary sm:block">
                      {row.descriptor}
                    </span>
                  </td>
                  <td className="hidden py-2 pe-4 sm:table-cell">{row.category}</td>
                  <td className="hidden py-2 pe-4 sm:table-cell">{row.account}</td>
                  <td className="py-2 text-end whitespace-nowrap tabular-nums">
                    {formatMoney(row.amountMinor, locale, dataset, { signed: true })}
                  </td>
                  <td className="text-end sm:hidden">
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      aria-controls={isOpen ? details : undefined}
                      aria-label={t('detailsOf', { merchant: row.merchant, date })}
                      onClick={() => {
                        toggle(row.id);
                      }}
                      className="inline-flex size-9 items-center justify-center rounded-md"
                    >
                      <svg
                        aria-hidden="true"
                        viewBox="0 0 12 12"
                        className={`size-3 ${isOpen ? 'rotate-180' : ''}`}
                        fill="none"
                      >
                        <path d="m2 4 4 4 4-4" stroke="currentColor" strokeWidth="1.5" />
                      </svg>
                    </button>
                  </td>
                </tr>
                {isOpen && (
                  <tr id={details} className="border-b border-hairline sm:hidden">
                    <td colSpan={4} className="pb-3">
                      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-ink-secondary">
                        <dt>{t('date')}</dt>
                        <dd className="text-ink">{date}</dd>
                        <dt>{t('category')}</dt>
                        <dd className="text-ink">{row.category}</dd>
                        <dt>{t('account')}</dt>
                        <dd className="text-ink">{row.account}</dd>
                        <dt>{t('descriptor')}</dt>
                        <dd className="wrap-anywhere text-ink">{row.descriptor}</dd>
                      </dl>
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
      {pages > 1 && (
        <nav aria-label={t('pages')} className="mt-4 flex flex-wrap items-center gap-3">
          <PageButton
            label={t('previous')}
            off={isPending || page === 0}
            onClick={() => {
              turnTo(page - 1);
            }}
          />
          <PageButton
            label={t('next')}
            off={isPending || page >= pages - 1}
            onClick={() => {
              turnTo(page + 1);
            }}
          />
          <p className="text-sm text-ink-secondary">
            {t('range', {
              from: formatCount(page * PAGE_SIZE + 1, locale, dataset),
              to: formatCount(page * PAGE_SIZE + rows.length, locale, dataset),
              page: formatCount(page + 1, locale, dataset),
              pages: formatCount(pages, locale, dataset),
            })}
          </p>
        </nav>
      )}
    </div>
  );
}

/** Stays focusable at the ends, so the keyboard doesn't lose its place. */
function PageButton({ label, off, onClick }: { label: string; off: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-disabled={off}
      onClick={onClick}
      className={`${buttonClass} aria-disabled:cursor-not-allowed aria-disabled:border-hairline aria-disabled:text-ink-secondary aria-disabled:no-underline forced-colors:aria-disabled:text-[GrayText]`}
    >
      {label}
    </button>
  );
}

function SortArrow({ dir }: { dir: 'asc' | 'desc' | null }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 12 12" className="size-3" fill="none">
      <path
        d={
          dir === 'asc'
            ? 'm2 8 4-4 4 4'
            : dir === 'desc'
              ? 'm2 4 4 4 4-4'
              : 'M3 5l3-3 3 3M3 7l3 3 3-3'
        }
        stroke="currentColor"
        strokeWidth={dir === null ? 1 : 1.75}
      />
    </svg>
  );
}
