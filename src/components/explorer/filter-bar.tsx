'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useContext, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';

import type { SpecLabels } from '@/core/describe';
import { countFilters, withFilters, withoutFilters, withPeriod } from '@/core/edit-spec';
import { formatAmount } from '@/core/format';
import type { PeriodContext } from '@/core/period';
import type { QuerySpec } from '@/core/spec';
import type { Dataset } from '@/data/catalog/types';
import type { ExplorerCatalog } from '@/server/explorer-catalog';

import { AI_MARK_ID } from '../ask/ids';

import { AiMarks, Mark } from './ai-mark';
import { buttonClass, SelectField } from './field';
import { FilterMenu, PanelStatus } from './filter-menu';
import { presetOf } from './period-presets';
import { usePanels } from './use-panels';

export type FilterBarProps = {
  spec: QuerySpec;
  onChange: (next: QuerySpec) => void;
  dataset: Dataset;
  catalog: ExplorerCatalog;
  ctx: PeriodContext;
  /** The labels of the answer on screen, or null while they belong to another query. */
  labels: SpecLabels | null;
  merchantNames: Record<string, string>;
  onMerchantNames: (names: Record<string, string>) => void;
  /** What a screen reader hears of the last answer. The sheet says it too: nothing outside it is heard. */
  updated: ReactNode;
};

/**
 * The filters (plan 4.5), each with its label and its current value. Below 640 px they move into a sheet
 * behind a "Filters (3)" button.
 */
export function FilterBar(props: FilterBarProps) {
  const t = useTranslations('Explorer.filters');
  const [sheet, setSheet] = useState(false);
  const { panels, load } = usePanels();
  const count = countFilters(props.spec.filters);
  const group = useRef<HTMLDivElement>(null);
  const Sheet = panels !== null && panels !== 'failed' ? panels.FilterSheet : null;

  return (
    <div ref={group} role="group" aria-label={t('title')} tabIndex={-1}>
      <button
        type="button"
        aria-haspopup="dialog"
        onPointerEnter={load}
        onFocus={load}
        onClick={() => {
          load();
          setSheet(true);
        }}
        className={`${buttonClass} sm:hidden`}
      >
        {t('button', { count })}
      </button>
      <div className="hidden flex-wrap items-end gap-x-3 gap-y-3 sm:flex">
        <FilterFields {...props} inline={false} />
        <ClearButton {...props} />
      </div>
      <Conditions {...props} group={group} />
      {sheet && !Sheet && (
        <div className="mt-2 sm:hidden">
          <PanelStatus failed={panels === 'failed'} />
        </div>
      )}
      {sheet && Sheet && (
        <Sheet
          onClose={() => {
            setSheet(false);
          }}
        >
          <FilterFields {...props} inline />
          <ClearButton {...props} />
          <p role="status" className="sr-only">
            {props.updated}
          </p>
        </Sheet>
      )}
    </div>
  );
}

function ClearButton({ spec, onChange, ctx }: Pick<FilterBarProps, 'spec' | 'onChange' | 'ctx'>) {
  const t = useTranslations('Explorer.filters');
  return (
    <button
      type="button"
      onClick={() => {
        onChange(withoutFilters(spec, ctx));
      }}
      className={buttonClass}
    >
      {t('clear')}
    </button>
  );
}

/** "Coffee", "Coffee, Bars" or "Coffee +3". */
function shorten(names: readonly string[]): string {
  return names.length > 2 ? `${names[0] ?? ''} +${names.length - 1}` : names.join(', ');
}

function FilterFields({
  spec,
  onChange,
  dataset,
  catalog,
  ctx,
  labels,
  merchantNames,
  onMerchantNames,
  inline,
}: FilterBarProps & { inline: boolean }) {
  // i18n-keys: Explorer.period.thisMonth, Explorer.period.lastMonth, Explorer.period.last30Days
  // i18n-keys: Explorer.period.last90Days, Explorer.period.thisYear, Explorer.period.last12Months
  const p = useTranslations('Explorer.period');
  const t = useTranslations('Explorer.filters');
  const locale = useLocale();
  const { filters } = spec;

  const preset = presetOf(filters.period);
  const categories = filters.categories?.include ?? [];
  const merchants = filters.merchants?.include ?? [];
  const accounts = filters.accounts ?? [];
  const { min, max } = filters.amount ?? {};
  const money = (amount: number) => formatAmount(amount, locale, dataset);
  const categoryName = (id: string) => catalog.categories.find((c) => c.id === id)?.name ?? id;
  const accountName = (id: string) => catalog.accounts.find((a) => a.id === id)?.name ?? id;

  return (
    <>
      <FilterMenu
        label={p('label')}
        part="period"
        inline={inline}
        value={
          filters.period === undefined
            ? p('all')
            : preset
              ? p(preset)
              : (labels?.period ?? p('another'))
        }
      >
        {({ PeriodPanel }, close) => (
          <PeriodPanel
            period={filters.period}
            ctx={ctx}
            dataset={dataset}
            withAll={spec.view.kind !== 'compare'}
            onChoose={(period) => {
              onChange(withPeriod(spec, period, ctx));
              close();
            }}
          />
        )}
      </FilterMenu>
      <FilterMenu
        label={t('category')}
        part="categories"
        inline={inline}
        value={categories.length > 0 ? shorten(categories.map(categoryName)) : t('anyCategory')}
      >
        {({ CategoryPanel }) => (
          <CategoryPanel
            chosen={categories}
            categories={catalog.categories}
            onChange={(include) => {
              onChange(withFilters(spec, { categories: { ...filters.categories, include } }));
            }}
          />
        )}
      </FilterMenu>
      <FilterMenu
        label={t('merchant')}
        part="merchants"
        inline={inline}
        value={
          merchants.length > 0
            ? shorten(merchants.map((id) => merchantNames[id] ?? t('oneMerchant')))
            : t('anyMerchant')
        }
      >
        {({ MerchantPanel }) => (
          <MerchantPanel
            datasetId={dataset.id}
            chosen={merchants}
            names={merchantNames}
            onChange={(include, names) => {
              onMerchantNames(names);
              onChange(withFilters(spec, { merchants: { ...filters.merchants, include } }));
            }}
          />
        )}
      </FilterMenu>
      <SelectField
        label={t('account')}
        part="accounts"
        value={accounts.length === 0 ? 'any' : accounts.length === 1 ? (accounts[0] ?? null) : null}
        other={shorten(accounts.map(accountName))}
        options={[
          { value: 'any', label: t('anyAccount') },
          ...catalog.accounts.map(({ id, name }) => ({ value: id, label: name })),
        ]}
        onChange={(id) => {
          onChange(withFilters(spec, { accounts: id === 'any' ? undefined : [id] }));
        }}
      />
      <FilterMenu
        label={t('amount')}
        part="amount"
        inline={inline}
        value={
          min !== undefined && max !== undefined
            ? t('amountBetween', { min: money(min), max: money(max) })
            : min !== undefined
              ? t('amountFrom', { min: money(min) })
              : max !== undefined
                ? t('amountTo', { max: money(max) })
                : t('anyAmount')
        }
      >
        {({ AmountPanel }, close) => (
          <AmountPanel
            amount={filters.amount}
            dataset={dataset}
            onApply={(amount) => {
              onChange(withFilters(spec, { amount }));
              close();
            }}
          />
        )}
      </FilterMenu>
      <SelectField
        label={t('direction')}
        part="direction"
        value={filters.direction ?? 'both'}
        options={[
          { value: 'both', label: t('both') },
          { value: 'out', label: t('out') },
          { value: 'in', label: t('in') },
        ]}
        onChange={(direction) => {
          onChange(withFilters(spec, { direction: direction === 'both' ? undefined : direction }));
        }}
      />
    </>
  );
}

/**
 * Filters that have no control of their own, such as "weekends" from a link or, later, from a question.
 * Each is named and can be removed, so that nothing narrows the results unseen.
 */
function Conditions({
  spec,
  onChange,
  catalog,
  labels,
  merchantNames,
  group,
}: FilterBarProps & { group: RefObject<HTMLElement | null> }) {
  const t = useTranslations('Explorer.conditions');
  const marks = useContext(AiMarks);
  const { filters } = spec;
  const without = (id: string, ids: readonly string[] = []) => ids.filter((other) => other !== id);

  const conditions = [
    ...(filters.categories?.exclude ?? []).map((id) => ({
      key: `category-${id}`,
      part: 'categoriesExcept' as const,
      label: t('except', { name: catalog.categories.find((c) => c.id === id)?.name ?? id }),
      change: {
        categories: {
          ...filters.categories,
          exclude: without(id, filters.categories?.exclude),
        },
      },
    })),
    ...(filters.merchants?.exclude ?? []).map((id) => ({
      key: `merchant-${id}`,
      part: 'merchantsExcept' as const,
      label: t('except', { name: merchantNames[id] ?? id }),
      change: {
        merchants: { ...filters.merchants, exclude: without(id, filters.merchants?.exclude) },
      },
    })),
    ...(filters.kinds
      ? [
          {
            key: 'kinds',
            part: 'kinds' as const,
            label: labels?.kinds ?? t('kinds'),
            change: { kinds: undefined },
          },
        ]
      : []),
    ...(filters.weekdays
      ? [
          {
            key: 'weekdays',
            part: 'weekdays' as const,
            label: labels?.weekdays ?? t('weekdays'),
            change: { weekdays: undefined },
          },
        ]
      : []),
    ...(filters.text !== undefined
      ? [
          {
            key: 'text',
            part: 'text' as const,
            label: t('text', { text: filters.text }),
            change: { text: undefined },
          },
        ]
      : []),
    ...(filters.includeTransfers
      ? [
          {
            key: 'transfers',
            part: 'includeTransfers' as const,
            label: t('transfers'),
            change: { includeTransfers: undefined },
          },
        ]
      : []),
  ];

  // Removing one takes its button away. The next one gets the focus, or the filters if it was the last.
  const count = conditions.length;
  const list = useRef<HTMLUListElement>(null);
  const removed = useRef<number | null>(null);
  useEffect(() => {
    if (removed.current === null) return;
    const left = list.current?.querySelectorAll('button');
    const next = left?.[Math.min(removed.current, left.length - 1)];
    removed.current = null;
    (next ?? group.current)?.focus();
  }, [count, group]);
  if (count === 0) return null;

  return (
    <ul ref={list} aria-label={t('title')} className="mt-3 flex flex-wrap gap-2">
      {conditions.map(({ key, part, label, change }, index) => (
        <li key={key}>
          <button
            type="button"
            aria-label={t('remove', { name: label })}
            aria-describedby={marks.has(part) ? AI_MARK_ID : undefined}
            onClick={() => {
              removed.current = index;
              onChange(withFilters(spec, change));
            }}
            className="inline-flex min-h-8 items-center gap-2 rounded-full border border-control bg-card px-3 text-sm text-ink hover:underline"
          >
            {label}
            <Mark shown={marks.has(part)} />
            <span aria-hidden="true">×</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
