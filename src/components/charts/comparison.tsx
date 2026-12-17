'use client';

import { useLocale, useTranslations } from 'next-intl';

import type { FormatDataset } from '@/core/format';
import type { ViewResult } from '@/core/result';

import { formatMeasure } from '../explorer/measure';

import { ChangeArrow, useChangeText, type Tone } from './change';
import { Tooltip } from './tooltip';
import { useMarks } from './use-marks';

export type Compare = Extract<ViewResult, { kind: 'compare' }>;

/** The groups of a comparison, and the ones past the limit as one more. */
export function useCompareRows(view: Compare) {
  const t = useTranslations('Charts');
  return [
    ...(view.items ?? []),
    ...(view.other
      ? [
          {
            ...view.other,
            key: 'other',
            label: t('other', { label: view.other.label, groups: view.other.groups }),
          },
        ]
      : []),
  ];
}

/** What makes a comparison less than plain: a period still under way, or one without all its data. */
export function CompareNotes({ view }: { view: Compare }) {
  const t = useTranslations('Charts');
  const notes = [...(view.aligned ? [t('aligned')] : []), ...(view.partial ? [t('unfair')] : [])];
  return notes.map((note) => (
    <p key={note} className="mt-3 text-sm text-ink-secondary">
      {note}
    </p>
  ));
}

/** Two periods side by side, and the change between them in words (plan 7.12). */
export function CompareTiles({
  view,
  dataset,
  tone,
}: {
  view: Compare;
  dataset: FormatDataset;
  tone: Tone;
}) {
  const t = useTranslations('Charts');
  const locale = useLocale();
  const changeText = useChangeText(view.unit, dataset);
  const sides = [
    { key: 'current', days: view.currentDays, value: view.current.value },
    { key: 'previous', days: view.previousDays, value: view.previous.value },
  ];

  return (
    <>
      <dl className="flex flex-wrap gap-3">
        {sides.map(({ key, days, value }) => (
          <div
            key={key}
            className="min-w-56 flex-1 rounded-lg border border-hairline bg-card p-4 sm:max-w-80"
          >
            <dt className="text-sm text-ink-secondary">{days?.label ?? t('noData')}</dt>
            <dd className="mt-1 text-3xl font-semibold tracking-tight">
              {formatMeasure(value, view.unit, locale, dataset)}
            </dd>
            {key === 'current' && view.change && (
              <dd className="mt-2">
                <ChangeArrow change={view.change} tone={tone} /> {changeText(view.change)}
              </dd>
            )}
          </div>
        ))}
      </dl>
      <CompareNotes view={view} />
    </>
  );
}

/**
 * One row per group: a ring for the period before and a dot for this one, on a shared scale, with a line
 * between them. The shapes tell the two apart without their colours.
 */
export function Dumbbells({ view, dataset }: { view: Compare; dataset: FormatDataset }) {
  const t = useTranslations('Charts');
  const locale = useLocale();
  const rows = useCompareRows(view);
  const changeText = useChangeText(view.unit, dataset);
  const { root, shown, mark, area } = useMarks(rows.length, 0);
  const format = (value: number | null) => formatMeasure(value, view.unit, locale, dataset);
  const largest = Math.max(
    ...rows.flatMap((row) => [row.current.value ?? 0, row.previous.value ?? 0]),
    1,
  );
  const at = (value: number) => (value / largest) * 100;
  const now = view.currentDays?.label ?? t('noData');
  const before = view.previousDays?.label ?? t('noData');

  return (
    <>
      <ul aria-label={t('legend')} className="mb-3 flex flex-wrap gap-x-5 gap-y-1 text-sm">
        <li className="flex items-center gap-2">
          <Ring /> {before}
        </li>
        <li className="flex items-center gap-2">
          <Filled /> {now}
        </li>
      </ul>
      <div ref={root} role="group" aria-label={t('dumbbells')}>
        {rows.map((row, index) => {
          const { current, previous } = row;
          const change = row.change && changeText(row.change);
          return (
            <div key={row.key} {...area(index)} className="relative">
              <div
                role="img"
                aria-label={t('markChange', {
                  label: row.label,
                  current: format(current.value),
                  previous: format(previous.value),
                  change: change ?? t('noData'),
                })}
                {...mark(index)}
                className="grid grid-cols-[1fr_auto] items-center gap-x-4 rounded-md py-1.5 text-sm hover:bg-page sm:grid-cols-[11rem_1fr_7rem]"
              >
                <span className="truncate">{row.label}</span>
                <span className="relative order-last col-span-2 mx-1.5 h-6 sm:order-none sm:col-span-1">
                  {current.value !== null && previous.value !== null && (
                    <span
                      className="absolute top-1/2 border-t border-control"
                      style={{
                        left: `${at(Math.min(current.value, previous.value))}%`,
                        width: `${at(Math.abs(current.value - previous.value))}%`,
                      }}
                    />
                  )}
                  {previous.value !== null && <Ring left={at(previous.value)} />}
                  {current.value !== null && <Filled left={at(current.value)} />}
                </span>
                <span className="text-end whitespace-nowrap tabular-nums">
                  {format(current.value)}
                </span>
              </div>
              {shown === index && (
                <Tooltip
                  value={change ?? t('noData')}
                  label={row.label}
                  details={[
                    `${now}: ${format(current.value)}`,
                    `${before}: ${format(previous.value)}`,
                  ]}
                  className="absolute end-0 top-full z-10"
                />
              )}
            </div>
          );
        })}
      </div>
      <CompareNotes view={view} />
    </>
  );
}

const placed = (left: number | undefined) =>
  left === undefined
    ? { className: 'inline-block', style: undefined }
    : {
        className: 'absolute top-1/2 -translate-x-1/2 -translate-y-1/2',
        style: { left: `${left}%` },
      };

/** Hollow: the period before. */
function Ring({ left }: { left?: number }) {
  const { className, style } = placed(left);
  return (
    <span
      aria-hidden="true"
      className={`size-3 rounded-full border-2 border-previous bg-card forced-colors:border-[CanvasText] ${className}`}
      style={style}
    />
  );
}

/** Filled: this period. */
function Filled({ left }: { left?: number }) {
  const { className, style } = placed(left);
  return (
    <span
      aria-hidden="true"
      className={`size-3 rounded-full bg-current-period ring-2 ring-card forced-colors:bg-[CanvasText] ${className}`}
      style={style}
    />
  );
}
