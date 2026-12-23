'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

import { categoryState, toggleCategory } from '@/core/edit-spec';
import { formatShortDate, intlLocale, parseLocaleNumber } from '@/core/format';
import { dataWindow, resolvePeriod, type PeriodContext } from '@/core/period';
import { foldForSearch, type MerchantMatch } from '@/core/search-text';
import { LIMITS } from '@/core/spec-values';
import type { Filters, Period } from '@/core/spec';
import type { Dataset, DatasetId } from '@/data/catalog/types';
import type { ExplorerCatalog } from '@/server/explorer-catalog';

import { keyAction } from '../keys';

import { CheckMark, MultiCombobox, scrollToActive, useActiveOption } from './combobox';
import { buttonClass, controlClass, fieldLabelClass } from './field';
import { PERIOD_PRESETS, PRESET_NAMES, presetOf, type PeriodPreset } from './period-presets';

/** Everything here loads on demand, in one file (use-panels.ts). */

/** The presets, with a check mark on the current one, and a range of dates below (plan 4.5). */
export function PeriodPanel({
  period,
  ctx,
  dataset,
  withAll,
  onChoose,
}: {
  period: Period | undefined;
  ctx: PeriodContext;
  dataset: Dataset;
  /** Whether "All dates" makes sense: a comparison needs a period. */
  withAll: boolean;
  onChoose: (period: Period | undefined) => void;
}) {
  // i18n-keys: Explorer.period.thisMonth, Explorer.period.lastMonth, Explorer.period.last30Days
  // i18n-keys: Explorer.period.last90Days, Explorer.period.thisYear, Explorer.period.last12Months
  // i18n-keys: Explorer.period.all
  const t = useTranslations('Explorer.period');
  const id = useId();
  const list = useRef<HTMLDivElement>(null);
  const names: (PeriodPreset | 'all')[] = [...PRESET_NAMES, ...(withAll ? (['all'] as const) : [])];
  const current = period === undefined ? 'all' : presetOf(period);
  const { active, setActive, onKeyDown } = useActiveOption(
    names,
    current ?? PRESET_NAMES[0] ?? null,
  );
  const choose = (wanted: string) => {
    const name = names.find((each) => each === wanted);
    if (name !== undefined) onChoose(name === 'all' ? undefined : PERIOD_PRESETS[name]);
  };

  useEffect(() => {
    list.current?.focus();
  }, []);

  return (
    <>
      <div
        ref={list}
        role="listbox"
        aria-label={t('label')}
        tabIndex={0}
        aria-activedescendant={active === null ? undefined : `${id}-${active}`}
        onKeyDown={(event) => {
          onKeyDown(event, choose, true);
          if (keyAction(event, { ' ': true }) && active !== null) {
            event.preventDefault();
            choose(active);
          }
        }}
        className="group rounded-md focus:outline-none"
      >
        {names.map((name) => (
          // The list handles the keys; aria-activedescendant points here.
          // eslint-disable-next-line jsx-a11y/click-events-have-key-events
          <div
            key={name}
            ref={name === active ? scrollToActive : undefined}
            id={`${id}-${name}`}
            role="option"
            aria-selected={name === current}
            tabIndex={-1}
            onMouseEnter={() => {
              setActive(name);
            }}
            onClick={() => {
              choose(name);
            }}
            className={`flex min-h-9 cursor-pointer items-center gap-2 rounded-md px-2 ${
              name === active
                ? 'bg-page outline-focus group-focus-visible:outline-2 group-focus-visible:-outline-offset-2'
                : ''
            }`}
          >
            <CheckMark state={name === current ? 'on' : 'off'} />
            {t(name)}
          </div>
        ))}
      </div>
      <DateRange period={period} ctx={ctx} dataset={dataset} onChoose={onChoose} />
    </>
  );
}

function DateRange({
  period,
  ctx,
  dataset,
  onChoose,
}: {
  period: Period | undefined;
  ctx: PeriodContext;
  dataset: Dataset;
  onChoose: (period: Period) => void;
}) {
  const t = useTranslations('Explorer.period');
  const id = useId();
  const locale = useLocale();
  const first = dataWindow(ctx.today).from;
  const last = ctx.today;
  const inside = (date: string) => (date < first ? first : date > last ? last : date);
  const range = period === undefined ? null : resolvePeriod(period, ctx);
  const [from, setFrom] = useState(range ? inside(range.from) : '');
  const [to, setTo] = useState(range ? inside(range.to) : '');
  const [wrong, setWrong] = useState(false);

  const field = (name: string, label: string, value: string, set: (value: string) => void) => (
    <div className="flex min-w-0 flex-1 flex-col gap-1">
      <label htmlFor={`${id}-${name}`} className="text-sm">
        {label}
      </label>
      <input
        id={`${id}-${name}`}
        type="date"
        min={first}
        max={last}
        value={value}
        aria-invalid={wrong}
        aria-describedby={wrong ? `${id}-wrong` : undefined}
        onChange={(event) => {
          set(event.target.value);
          setWrong(false);
        }}
        className={`${controlClass} w-full px-2`}
      />
    </div>
  );

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        // The browser doesn't enforce min and max here, and a year can be typed as 0020.
        const end = to === '' ? last : to;
        if (from < first || from > end || end > last) setWrong(true);
        else onChoose({ type: 'range', from, ...(to === '' ? {} : { to }) });
      }}
      className="mt-3 border-t border-hairline pt-3"
    >
      <fieldset>
        <legend className={fieldLabelClass}>{t('custom')}</legend>
        <div className="mt-2 grid grid-cols-[repeat(auto-fit,minmax(9.5rem,1fr))] gap-2">
          {field('from', t('from'), from, setFrom)}
          {field('to', t('to'), to, setTo)}
        </div>
        {wrong && (
          <p id={`${id}-wrong`} role="alert" className="mt-2 text-sm font-medium">
            {t('wrongRange', {
              first: formatShortDate(first, locale, dataset),
              last: formatShortDate(last, locale, dataset),
            })}
          </p>
        )}
        <button type="submit" className={`${buttonClass} mt-3`}>
          {t('apply')}
        </button>
      </fieldset>
    </form>
  );
}

/** Both levels of categories. Choosing a parent chooses all its children (plan 6.2). */
export function CategoryPanel({
  chosen,
  categories,
  onChange,
}: {
  chosen: readonly string[];
  categories: ExplorerCatalog['categories'];
  onChange: (chosen: string[]) => void;
}) {
  const t = useTranslations('Explorer.filters');
  const [text, setText] = useState('');
  const wanted = foldForSearch(text);
  // By the start of any word, as merchant search does: "co" is Coffee and not Income.
  const matches = (name: string) => ` ${foldForSearch(name)}`.includes(` ${wanted}`);

  // A parent that matches shows all its children, and a child that matches shows its parent.
  const groups = categories
    .filter((c) => c.parentId === null)
    .map((parent) => {
      const children = categories.filter((c) => c.parentId === parent.id);
      const found = matches(parent.name) ? children : children.filter((c) => matches(c.name));
      const shown = matches(parent.name) || found.length > 0 ? [parent, ...found] : [];
      return {
        id: parent.id,
        label: parent.name,
        options: shown.map((c) => ({
          id: c.id,
          label: c.name,
          state: categoryState(chosen, c.id, categories),
          nested: c.parentId !== null,
        })),
      };
    });

  return (
    <MultiCombobox
      label={t('category')}
      placeholder={t('searchCategories')}
      text={text}
      onText={setText}
      groups={groups}
      message={groups.every((g) => g.options.length === 0) ? t('nothing') : null}
      onToggle={(id) => {
        onChange(toggleCategory(chosen, id, categories));
      }}
    />
  );
}

/** Long enough to finish a word, short enough to feel immediate. */
const TYPING_MS = 200;

function useSettled(value: string): string {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => {
      setSettled(value);
    }, TYPING_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [value]);
  return settled;
}

/** Merchants, searched for by name with the function the AI will use (plan 6.3). */
export function MerchantPanel({
  datasetId,
  chosen,
  names,
  onChange,
}: {
  datasetId: DatasetId;
  chosen: readonly string[];
  names: Record<string, string>;
  /** The ids, and the names of any that are new. */
  onChange: (chosen: string[], names: Record<string, string>) => void;
}) {
  const t = useTranslations('Explorer.filters');
  const [text, setText] = useState('');
  const wanted = useSettled(text.trim());
  const { data, isError, isPlaceholderData } = useQuery({
    queryKey: ['merchants', datasetId, wanted],
    queryFn: async ({ signal }) => {
      const params = new URLSearchParams({ ds: datasetId, q: wanted });
      const response = await fetch(`/api/merchants?${params.toString()}`, { signal });
      if (!response.ok) throw new Error(`/api/merchants answered ${response.status}`);
      return ((await response.json()) as { merchants: MerchantMatch[] }).merchants;
    },
    enabled: wanted !== '',
    placeholderData: keepPreviousData,
    staleTime: Infinity,
  });
  const found = text.trim() === '' ? [] : (data ?? []);
  const others = found.filter((m) => !chosen.includes(m.id));
  const guessing = others.some((m) => m.match === 'similar');
  const full = chosen.length >= LIMITS.ids;

  return (
    <MultiCombobox
      label={t('merchant')}
      placeholder={t('searchMerchants')}
      text={text}
      onText={setText}
      groups={[
        {
          id: 'chosen',
          label: t('chosen'),
          showLabel: true,
          options: chosen.map((id) => ({
            id,
            label: names[id] ?? t('oneMerchant'),
            state: 'on' as const,
          })),
        },
        {
          id: 'found',
          label: guessing ? t('similar') : t('found'),
          showLabel: true,
          options: full ? [] : others.map(({ id, name }) => ({ id, label: name, state: 'off' })),
        },
      ]}
      message={
        isError
          ? t('searchFailed')
          : full
            ? t('tooMany', { count: LIMITS.ids })
            : text.trim() === ''
              ? t('typeMerchant')
              : found.length > 0
                ? null
                : data && !isPlaceholderData && wanted === text.trim()
                  ? t('nothing')
                  : t('searching')
      }
      onToggle={(id) => {
        if (chosen.includes(id)) {
          onChange(
            chosen.filter((other) => other !== id),
            {},
          );
        } else {
          onChange([...chosen, id], { [id]: found.find((m) => m.id === id)?.name ?? id });
          setText('');
        }
      }}
    />
  );
}

/** The largest amount a spec takes (src/core/spec.ts). */
const MAX_AMOUNT = 1e12;

export function AmountPanel({
  amount,
  dataset,
  onApply,
}: {
  amount: Filters['amount'];
  dataset: Dataset;
  onApply: (amount: Filters['amount']) => void;
}) {
  // i18n-keys: Explorer.filters.min, Explorer.filters.max
  const t = useTranslations('Explorer.filters');
  const locale = useLocale();
  const id = useId();
  const first = useRef<HTMLInputElement>(null);
  const second = useRef<HTMLInputElement>(null);
  const decimalComma = locale === 'es' && dataset.id === 'co';
  const write = (value: number | undefined) =>
    value === undefined
      ? ''
      : new Intl.NumberFormat(intlLocale(locale, dataset), { maximumFractionDigits: 6 }).format(
          value,
        );
  /** Undefined when empty, and null when it isn't an amount. */
  const read = (text: string): number | null | undefined => {
    const digits = text.replace(/US\$|USD|COP|\$|\s/gi, '');
    if (digits === '') return undefined;
    const value = /^\d[\d.,]*$/.test(digits) ? parseLocaleNumber(digits, decimalComma) : null;
    return value !== null && Number.isFinite(value) && value <= MAX_AMOUNT ? value : null;
  };
  const [min, setMin] = useState(write(amount?.min));
  const [max, setMax] = useState(write(amount?.max));
  const [wrong, setWrong] = useState<'min' | 'max' | 'both' | 'order' | null>(null);

  useEffect(() => {
    first.current?.focus();
  }, []);

  const fail = (what: NonNullable<typeof wrong>) => {
    setWrong(what);
    (what === 'max' ? second : first).current?.focus();
  };

  const isWrong = (name: 'min' | 'max') => wrong === name || wrong === 'both' || wrong === 'order';
  const field = (name: 'min' | 'max', value: string, set: (value: string) => void) => (
    <div className="flex min-w-0 flex-1 flex-col gap-1">
      <label htmlFor={`${id}-${name}`} className="text-sm">
        {t(name)}
      </label>
      <input
        ref={name === 'min' ? first : second}
        id={`${id}-${name}`}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        value={value}
        aria-invalid={isWrong(name)}
        aria-describedby={isWrong(name) ? `${id}-wrong ${id}-hint` : `${id}-hint`}
        onChange={(event) => {
          set(event.target.value);
          setWrong(null);
        }}
        className={`${controlClass} w-full`}
      />
    </div>
  );

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        const [low, high] = [read(min), read(max)];
        if (low === null || high === null)
          fail(low !== null ? 'max' : high !== null ? 'min' : 'both');
        else if (low !== undefined && high !== undefined && low > high) fail('order');
        else {
          onApply({
            ...(low === undefined ? {} : { min: low }),
            ...(high === undefined ? {} : { max: high }),
          });
        }
      }}
    >
      <div className="flex gap-2">
        {field('min', min, setMin)}
        {field('max', max, setMax)}
      </div>
      <p id={`${id}-hint`} className="mt-2 text-sm text-ink-secondary">
        {t('amountHint', { currency: dataset.currency })}
      </p>
      {wrong && (
        <p id={`${id}-wrong`} role="alert" className="mt-2 text-sm font-medium">
          {wrong === 'order'
            ? t('wrongOrder')
            : t('wrongNumber', { field: wrong, example: write(1250.5) })}
        </p>
      )}
      <button type="submit" className={`${buttonClass} mt-3`}>
        {t('apply')}
      </button>
    </form>
  );
}

/**
 * The filters on a phone, in the browser's own modal dialog: it keeps the focus inside, closes with
 * Escape and gives the focus back.
 */
export function FilterSheet({ children, onClose }: { children: ReactNode; onClose: () => void }) {
  const t = useTranslations('Explorer.filters');
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-labelledby={id}
      onClose={onClose}
      className="fixed inset-x-0 top-auto bottom-0 m-0 max-h-[90dvh] w-full max-w-none overflow-y-auto rounded-t-xl border border-control bg-page p-4 text-ink backdrop:bg-black/50"
    >
      <h2 id={id} className="text-lg font-semibold">
        {t('title')}
      </h2>
      <div className="mt-4 flex flex-col items-start gap-4">{children}</div>
      <button
        type="button"
        onClick={() => {
          dialog.current?.close();
        }}
        className={`${buttonClass} mt-6 w-full`}
      >
        {t('show')}
      </button>
    </dialog>
  );
}
