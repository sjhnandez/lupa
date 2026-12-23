'use client';

import { useTranslations } from 'next-intl';
import { useRef, type KeyboardEvent } from 'react';

import { comparisonKind, comparisonKinds, withComparison, withView } from '@/core/edit-spec';
import type { PeriodContext } from '@/core/period';
import { DEFAULT_GROUPS } from '@/core/query';
import { METRICS } from '@/core/spec-values';
import type { QuerySpec, View } from '@/core/spec';

import { keyAction } from '../keys';

import { Mark, useMark } from './ai-mark';
import { SelectField } from './field';

const KINDS = ['list', 'total', 'breakdown', 'trend', 'compare'] as const;

export const viewTabId = (kind: View['kind']) => `view-${kind}`;
export const VIEW_PANEL_ID = 'view-panel';

/**
 * The kind of view, as tabs, and the controls of the one on screen (plan 4.5). The arrow keys move between
 * tabs and Enter opens one, since opening asks for new results.
 */
export function ViewBar({
  spec,
  onChange,
  ctx,
  parents,
  comparedWith,
}: {
  spec: QuerySpec;
  onChange: (next: QuerySpec) => void;
  ctx: PeriodContext;
  parents: ReadonlySet<string>;
  /** How a comparison with any other period reads, if the answer on screen has one. */
  comparedWith: string | null;
}) {
  // i18n-keys: Explorer.view.list, Explorer.view.total, Explorer.view.breakdown, Explorer.view.trend
  // i18n-keys: Explorer.view.compare
  const t = useTranslations('Explorer.view');
  const tabs = useRef<HTMLDivElement>(null);
  const { marked, describedBy } = useMark('view');

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const all = [...(tabs.current?.querySelectorAll<HTMLElement>('[role=tab]') ?? [])];
    const at = all.indexOf(event.currentTarget);
    const to = keyAction(event, {
      ArrowRight: (at + 1) % all.length,
      ArrowLeft: (at - 1 + all.length) % all.length,
      Home: 0,
      End: all.length - 1,
    });
    if (to === undefined) return;
    event.preventDefault();
    all[to]?.focus();
  };

  return (
    <div className="mt-6">
      <div
        ref={tabs}
        role="tablist"
        aria-label={t('label')}
        className="flex flex-wrap gap-x-1 border-b border-control"
      >
        {KINDS.map((kind) => {
          const selected = kind === spec.view.kind;
          return (
            <button
              key={kind}
              id={viewTabId(kind)}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={VIEW_PANEL_ID}
              aria-describedby={selected ? describedBy : undefined}
              tabIndex={selected ? 0 : -1}
              onKeyDown={onKeyDown}
              onClick={() => {
                onChange(withView(spec, kind, ctx, parents));
              }}
              // Forced colours would draw the transparent line too, under every tab.
              className="min-h-10 border-b-3 border-transparent px-3 font-medium text-ink-secondary hover:text-ink aria-selected:border-accent aria-selected:text-ink forced-colors:not-aria-selected:border-[Canvas]"
            >
              {t(kind)}
              <Mark shown={selected && marked} />
            </button>
          );
        })}
      </div>
      <ViewControls spec={spec} onChange={onChange} ctx={ctx} comparedWith={comparedWith} />
    </div>
  );
}

const SORTS = {
  newest: { by: 'date', dir: 'desc' },
  oldest: { by: 'date', dir: 'asc' },
  largest: { by: 'amount', dir: 'desc' },
  smallest: { by: 'amount', dir: 'asc' },
  merchant: { by: 'merchant', dir: 'asc' },
  merchantDesc: { by: 'merchant', dir: 'desc' },
} as const;
type Sort = keyof typeof SORTS;
const SORT_NAMES = Object.keys(SORTS) as Sort[];

const GROUPS = ['parent_category', 'category', 'merchant', 'account', 'weekday'] as const;
const COMPARED_GROUPS = ['none', 'parent_category', 'category', 'merchant'] as const;

function ViewControls({
  spec,
  onChange,
  ctx,
  comparedWith,
}: {
  spec: QuerySpec;
  onChange: (next: QuerySpec) => void;
  ctx: PeriodContext;
  comparedWith: string | null;
}) {
  // i18n-keys: Explorer.controls.metric.sum, Explorer.controls.metric.count
  // i18n-keys: Explorer.controls.metric.avg, Explorer.controls.metric.max
  // i18n-keys: Explorer.controls.sort.newest, Explorer.controls.sort.oldest
  // i18n-keys: Explorer.controls.sort.largest, Explorer.controls.sort.smallest
  // i18n-keys: Explorer.controls.sort.merchant, Explorer.controls.sort.merchantDesc
  // i18n-keys: Explorer.controls.by.none, Explorer.controls.by.parent_category
  // i18n-keys: Explorer.controls.by.category, Explorer.controls.by.merchant
  // i18n-keys: Explorer.controls.by.account, Explorer.controls.by.weekday
  // i18n-keys: Explorer.controls.bucket.day, Explorer.controls.bucket.week
  // i18n-keys: Explorer.controls.bucket.month
  // i18n-keys: Explorer.controls.with.before, Explorer.controls.with.yearBefore
  const t = useTranslations('Explorer.controls');
  const { view } = spec;
  const set = (next: View) => {
    onChange({ ...spec, view: next });
  };

  /** "Top 10". A number set by a link that isn't offered becomes one more option. */
  const limitField = (
    limit: number | undefined,
    offered: readonly number[],
    onLimit: (limit: number | undefined) => void,
  ) => {
    // Groups stop at 10 unless told otherwise. Lists don't stop, and there are only 7 days of the week.
    const isWhole = view.kind === 'list' || (view.kind === 'breakdown' && view.by === 'weekday');
    const usual = isWhole ? undefined : DEFAULT_GROUPS;
    const numbers = [...new Set([...offered, ...(limit === undefined ? [] : [limit])])];
    return (
      <SelectField
        label={t('limit')}
        part="limit"
        value={String(limit ?? usual ?? 'all')}
        options={[
          ...(usual === undefined ? [{ value: 'all', label: t('all') }] : []),
          ...numbers
            .sort((a, b) => a - b)
            .map((count) => ({ value: String(count), label: t('top', { count }) })),
        ]}
        onChange={(value) => {
          onLimit(value === 'all' || Number(value) === usual ? undefined : Number(value));
        }}
      />
    );
  };
  /** The view without a key, or with it: the schema refuses undefined ones in the URL. */
  const withLimit = <V extends View>({ ...next }: V, limit: number | undefined): V => {
    if ('limit' in next) delete next.limit;
    return limit === undefined ? next : { ...next, limit };
  };

  return (
    <div className="mt-3 grid grid-cols-2 items-end gap-3 sm:flex sm:flex-wrap">
      {view.kind !== 'list' && (
        <SelectField
          label={t('metric.label')}
          part="metric"
          value={view.metric}
          options={METRICS.map((metric) => ({ value: metric, label: t(`metric.${metric}`) }))}
          onChange={(metric) => {
            set({ ...view, metric });
          }}
        />
      )}
      {view.kind === 'list' && (
        <>
          <SelectField
            label={t('sort.label')}
            part="sort"
            value={
              SORT_NAMES.find(
                (name) =>
                  SORTS[name].by === (view.sort?.by ?? 'date') &&
                  SORTS[name].dir === (view.sort?.dir ?? 'desc'),
              ) ?? null
            }
            options={SORT_NAMES.map((name) => ({ value: name, label: t(`sort.${name}`) }))}
            onChange={(name) => {
              const { kind, limit } = view;
              set({
                kind,
                ...(name === 'newest' ? {} : { sort: SORTS[name] }),
                ...(limit === undefined ? {} : { limit }),
              });
            }}
          />
          {limitField(view.limit, [10, 25, 50, 100], (limit) => {
            set(withLimit(view, limit));
          })}
        </>
      )}
      {view.kind === 'breakdown' && (
        <>
          <SelectField
            label={t('by.label')}
            part="by"
            value={view.by}
            options={GROUPS.map((by) => ({ value: by, label: t(`by.${by}`) }))}
            onChange={(by) => {
              set({ ...view, by });
            }}
          />
          <SelectField
            label={t('sort.label')}
            part="sort"
            value={
              view.sort ??
              (view.by === 'weekday' && view.limit === undefined ? 'label' : 'value_desc')
            }
            options={[
              { value: 'value_desc', label: t('sort.largest') },
              { value: 'value_asc', label: t('sort.smallest') },
              { value: 'label', label: view.by === 'weekday' ? t('sort.week') : t('sort.name') },
            ]}
            onChange={(sort) => {
              set({ ...view, sort });
            }}
          />
          {limitField(view.limit, view.by === 'weekday' ? [3, 5] : [5, 10, 20], (limit) => {
            set(withLimit(view, limit));
          })}
        </>
      )}
      {view.kind === 'trend' && (
        <SelectField
          label={t('bucket.label')}
          part="bucket"
          value={view.bucket}
          options={(['day', 'week', 'month'] as const).map((bucket) => ({
            value: bucket,
            label: t(`bucket.${bucket}`),
          }))}
          onChange={(bucket) => {
            set({ ...view, bucket });
          }}
        />
      )}
      {view.kind === 'compare' && (
        <>
          <SelectField
            label={t('with.label')}
            part="with"
            value={comparisonKind(spec.filters.period, view.with, ctx)}
            other={comparedWith ?? t('with.another')}
            options={comparisonKinds(spec.filters.period, ctx).map((kind) => ({
              value: kind,
              label: t(`with.${kind}`),
            }))}
            onChange={(kind) => {
              onChange(withComparison(spec, kind, ctx));
            }}
          />
          <SelectField
            label={t('by.label')}
            part="by"
            value={view.by ?? 'none'}
            options={COMPARED_GROUPS.map((by) => ({ value: by, label: t(`by.${by}`) }))}
            onChange={(by) => {
              const { kind, metric } = view;
              set(by === 'none' ? { kind, metric, with: view.with } : { ...view, by });
            }}
          />
          {view.by !== undefined &&
            view.by !== 'none' &&
            limitField(view.limit, [5, 10, 20], (limit) => {
              set(withLimit(view, limit));
            })}
        </>
      )}
    </div>
  );
}
