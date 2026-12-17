'use client';

import { range } from 'd3-array';
import { scaleLinear } from 'd3-scale';
import { area as areaPath, line as linePath } from 'd3-shape';
import { useLocale, useTranslations } from 'next-intl';
import type { PointerEvent } from 'react';

import {
  formatAmount,
  formatBucket,
  formatCompactMoney,
  formatCount,
  type FormatDataset,
} from '@/core/format';
import type { ViewResult } from '@/core/result';

import { formatMeasure } from '../explorer/measure';

import { Tooltip } from './tooltip';
import { useMarks } from './use-marks';

export type TrendView = Extract<ViewResult, { kind: 'trend' }>;

/** Where an axis stops writing amounts in full (dataviz skill, marks). */
const COMPACT_FROM = 10_000;

/** "nov de 2025" fits under a chart three times on a phone. "18 de nov de 2025" does not. */
const LONG_NAME = 11;

/** A column: at most 24 px, and 2 px from the next. */
const COLUMN = 'min(24px, calc(100% - 2px))';

/**
 * How far past the average a column must rise, and the average above zero, for a gap where they cross.
 * In hundredths of the height, about 7 px: closer, the gap would hide the column's end or the axis.
 */
const CLEAR = 3;

/** At most `most` positions, evenly spread, with the first and the last. */
function spread(count: number, most: number): Set<number> {
  if (count <= most) return new Set(range(count));
  return new Set(range(most).map((i) => Math.round((i * (count - 1)) / (most - 1))));
}

/**
 * A trend: a line for days, and columns with their average for weeks and months (plan 7.12). Positions are
 * percentages, so it fits any width without measuring, in the server's HTML too. The SVG holds only what
 * can stretch; text and dots are HTML on top.
 */
export function Trend({ view, dataset }: { view: TrendView; dataset: FormatDataset }) {
  const t = useTranslations('Charts');
  const locale = useLocale();
  const { buckets, unit, average } = view;
  const count = buckets.length;
  const isLine = view.bucket === 'day' && count > 1;
  const { root, current, shown, show, leave, mark } = useMarks(count, count - 1);

  // Round numbers are round in dollars or pesos, not in cents.
  const major = (value: number) => (unit === 'money' ? value / 100 : value);
  const highest = Math.max(
    ...buckets.map((bucket) => major(bucket.value ?? 0)),
    isLine ? 0 : major(average ?? 0),
  );
  const scale = scaleLinear()
    .domain([0, highest || 1])
    .nice(4)
    .range([0, 100]);
  const ticks = scale.ticks(4).filter((tick) => unit === 'money' || Number.isInteger(tick));
  const compact = unit === 'money' && Math.max(...ticks) >= COMPACT_FROM;
  const tickLabel = (tick: number) =>
    unit === 'count'
      ? formatCount(tick, locale, dataset)
      : compact
        ? formatCompactMoney(tick * 100, locale, dataset)
        : formatAmount(tick, locale, dataset);
  const widest = ticks.map(tickLabel).reduce((a, b) => (b.length > a.length ? b : a), '');

  const x = (index: number) => ((index + 0.5) / count) * 100;
  const y = (value: number) => scale(major(value));
  const format = (value: number | null) => formatMeasure(value, unit, locale, dataset);

  const points = buckets.map((bucket, index) => ({ index, value: bucket.value }));
  const drawn = points.filter((p): p is { index: number; value: number } => p.value !== null);
  const last = drawn.at(-1);
  const line = linePath<(typeof points)[number]>()
    .defined((p) => p.value !== null)
    .x((p) => x(p.index))
    .y((p) => 100 - y(p.value ?? 0));
  const wash = areaPath<(typeof points)[number]>()
    .defined((p) => p.value !== null)
    .x((p) => x(p.index))
    .y0(100)
    .y1((p) => 100 - y(p.value ?? 0));

  // A week's label is a range, too long for an axis, so the axis has the day it starts.
  const starts = { from: buckets[0]?.start ?? '', to: buckets.at(-1)?.start ?? '' };
  const names = buckets.map(({ start, label }) =>
    view.bucket === 'week' ? formatBucket(start, 'day', starts, locale, dataset) : label,
  );
  const isLong = names.some((name) => name.length > LONG_NAME);
  const onPhone = spread(count, isLong ? 2 : 3);
  const onDesktop = spread(count, isLong ? 4 : 6);
  const details = (index: number) => {
    const bucket = buckets[index];
    if (!bucket) return [];
    return [
      ...(unit === 'count' ? [] : [t('transactions', { count: bucket.count })]),
      ...(bucket.partial ? [t('partial')] : []),
      ...(!isLine && average !== null ? [t('average', { value: format(average) })] : []),
    ];
  };
  const at = shown === null ? null : buckets[shown];
  /** To the nearest mark. A tap presses without moving. */
  const follow = ({ clientX, currentTarget }: PointerEvent) => {
    const box = currentTarget.getBoundingClientRect();
    const index = Math.floor(((clientX - box.left) / box.width) * count);
    show(Math.max(0, Math.min(count - 1, index)));
  };

  return (
    <div className="grid grid-cols-[auto_1fr] gap-x-2 text-xs text-ink-secondary tabular-nums">
      {/* Above the plot, where they can't cover a mark. The table and the marks' names have both. */}
      <p aria-hidden="true" className="col-span-2 mb-3 flex items-center gap-2 text-sm text-ink">
        {isLine && last && (
          <>
            <span className="size-2.5 rounded-full bg-accent" />
            {buckets[last.index]?.label}: {format(last.value)}
          </>
        )}
        {!isLine && average !== null && (
          <>
            <span className="w-5 border-t-2 border-dashed border-ink-secondary" />
            {t('average', { value: format(average) })}
          </>
        )}
      </p>
      <div className="relative" aria-hidden="true">
        <span className="invisible">{widest}</span>
        {ticks.map((tick) => (
          <span
            key={tick}
            className="absolute end-0 translate-y-1/2 whitespace-nowrap"
            style={{ bottom: `${scale(tick)}%` }}
          >
            {tickLabel(tick)}
          </span>
        ))}
      </div>
      <div
        ref={root}
        role="group"
        aria-label={isLine ? t('line') : t('columns')}
        // A finger that moves sideways reads the chart; up and down still scrolls the page.
        className="relative h-56 touch-pan-y"
        onPointerDown={follow}
        onPointerMove={follow}
        onPointerLeave={leave}
      >
        {ticks.map((tick) => (
          <div
            key={tick}
            className={`absolute inset-x-0 border-t ${tick === 0 ? 'border-axis' : 'border-grid forced-colors:opacity-40'}`}
            style={{ bottom: `${scale(tick)}%` }}
          />
        ))}

        {!isLine &&
          drawn.map(({ index, value }) => (
            <div
              key={index}
              className="absolute inset-y-0 flex items-end justify-center"
              style={{ left: `${(index / count) * 100}%`, width: `${100 / count}%` }}
            >
              <div
                className={`rounded-t-[4px] bg-accent ${
                  shown === index ? 'outline-2 outline-offset-1 outline-ink' : ''
                }`}
                style={{
                  width: COLUMN,
                  height: `${y(value)}%`,
                  minHeight: value > 0 ? 2 : 0,
                }}
              />
              {average !== null && Math.min(y(average), y(value) - y(average)) > CLEAR && (
                // The dashes show in this gap. Their gray is close to the column's colour, and in forced
                // colours it is the same.
                <div
                  data-gap
                  className="absolute left-1/2 h-[4.5px] -translate-x-1/2 translate-y-1/2 bg-card"
                  style={{ width: COLUMN, bottom: `${y(average)}%` }}
                />
              )}
            </div>
          ))}

        <svg
          aria-hidden="true"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          className="absolute inset-0 size-full overflow-visible text-accent"
        >
          {isLine && (
            <>
              <path d={wash(points) ?? ''} fill="currentColor" opacity={0.1} />
              <path
                d={line(points) ?? ''}
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
              />
            </>
          )}
          {!isLine && average !== null && (
            <line
              x1={0}
              x2={100}
              y1={100 - y(average)}
              y2={100 - y(average)}
              className="stroke-ink-secondary"
              strokeWidth={1.5}
              strokeDasharray="6 4"
              vectorEffect="non-scaling-stroke"
            />
          )}
        </svg>

        {isLine && shown !== null && (
          <div
            aria-hidden="true"
            className="absolute inset-y-0 border-s border-control"
            style={{ left: `${x(shown)}%` }}
          />
        )}
        {isLine && last && <Dot left={x(last.index)} bottom={y(last.value)} />}
        {isLine && shown !== null && at != null && at.value !== null && (
          <Dot left={x(shown)} bottom={y(at.value)} />
        )}

        {/* Only the current mark and its neighbours: a year and a half of days is 548. */}
        {buckets.map((bucket, index) =>
          Math.abs(index - current) > 1 ? null : (
            <div
              key={bucket.start}
              role="img"
              aria-label={
                bucket.count === 0
                  ? t('markEmpty', { label: bucket.label })
                  : unit === 'count'
                    ? t('markCount', {
                        label: bucket.label,
                        transactions: t('transactions', { count: bucket.count }),
                      })
                    : t('mark', {
                        label: bucket.label,
                        value: format(bucket.value),
                        transactions: t('transactions', { count: bucket.count }),
                      })
              }
              {...mark(index)}
              className="pointer-events-none absolute inset-y-0 -translate-x-1/2 rounded-md"
              style={{ left: `${x(index)}%`, width: `max(24px, ${100 / count}%)` }}
            />
          ),
        )}
        {shown !== null && at != null && (
          <Tooltip
            value={format(at.value)}
            label={at.label}
            details={details(shown)}
            className="absolute top-full z-10"
            style={{ left: `${x(shown)}%`, transform: `translateX(-${x(shown)}%)` }}
          />
        )}
      </div>
      <div className="relative col-start-2 mt-1 h-5" aria-hidden="true">
        {buckets.map((bucket, index) =>
          onPhone.has(index) || onDesktop.has(index) ? (
            <span
              key={bucket.start}
              className={`absolute whitespace-nowrap ${
                onPhone.has(index) ? (onDesktop.has(index) ? '' : 'sm:hidden') : 'hidden sm:block'
              }`}
              style={{ left: `${x(index)}%`, transform: `translateX(-${x(index)}%)` }}
            >
              {names[index]}
            </span>
          ) : null,
        )}
      </div>
    </div>
  );
}

function Dot({ left, bottom }: { left: number; bottom: number }) {
  return (
    <div
      aria-hidden="true"
      className="absolute size-2.5 -translate-x-1/2 translate-y-1/2 rounded-full bg-accent ring-2 ring-card"
      style={{ left: `${left}%`, bottom: `${bottom}%` }}
    />
  );
}
