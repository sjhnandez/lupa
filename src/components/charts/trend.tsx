'use client';

import { area as areaPath, line as linePath } from 'd3-shape';
import { useLocale, useTranslations } from 'next-intl';

import {
  formatAmount,
  formatBucket,
  formatCompactMoney,
  formatCount,
  type FormatDataset,
} from '@/core/format';
import type { ViewResult } from '@/core/result';

import { formatMeasure } from '../explorer/measure';

import { COLUMN, Crosshair, Dot, heightScale, middle, Plot } from './plot';

export type TrendView = Extract<ViewResult, { kind: 'trend' }>;

/** Where an axis stops writing amounts in full (dataviz skill, marks). */
const COMPACT_FROM = 10_000;

/**
 * How far past the average a column must rise, and the average above zero, for a gap where they cross.
 * In hundredths of the height, about 7 px: closer, the gap would hide the column's end or the axis.
 */
const CLEAR = 3;

/**
 * A trend: a line for days, and columns with their average for weeks and months (plan 7.12), in the
 * frame of plot.tsx.
 */
export function Trend({ view, dataset }: { view: TrendView; dataset: FormatDataset }) {
  const t = useTranslations('Charts');
  const locale = useLocale();
  const { buckets, unit, average } = view;
  const count = buckets.length;
  const isLine = view.bucket === 'day' && count > 1;

  // Round numbers are round in dollars or pesos, not in cents.
  const major = (value: number) => (unit === 'money' ? value / 100 : value);
  const highest = Math.max(
    ...buckets.map((bucket) => major(bucket.value ?? 0)),
    isLine ? 0 : major(average ?? 0),
  );
  const scale = heightScale(highest);
  const ticks = scale.ticks(4).filter((tick) => unit === 'money' || Number.isInteger(tick));
  const compact = unit === 'money' && Math.max(...ticks) >= COMPACT_FROM;
  const tickLabel = (tick: number) =>
    unit === 'count'
      ? formatCount(tick, locale, dataset)
      : compact
        ? formatCompactMoney(tick * 100, locale, dataset)
        : formatAmount(tick, locale, dataset);

  const x = (index: number) => middle(index, count);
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
  const details = (index: number) => {
    const bucket = buckets[index];
    if (!bucket) return [];
    return [
      ...(unit === 'count' ? [] : [t('transactions', { count: bucket.count })]),
      ...(bucket.partial ? [t('partial')] : []),
      ...(!isLine && average !== null ? [t('average', { value: format(average) })] : []),
    ];
  };
  const marks = buckets.map((bucket, index) => {
    const { value } = bucket;
    const label = bucket.partial ? `${bucket.label} (${t('partial')})` : bucket.label;
    return {
      key: bucket.start,
      tick: names[index] ?? '',
      name: () => {
        const transactions = t('transactions', { count: bucket.count });
        if (bucket.count === 0) return t('markEmpty', { label });
        return unit === 'count'
          ? t('markCount', { label, transactions })
          : t('mark', { label, value: format(value), transactions });
      },
      tooltip: () => ({ value: format(value), label: bucket.label, details: details(index) }),
    };
  });

  return (
    <Plot
      label={isLine ? t('line') : t('columns')}
      ticks={ticks.map((tick) => ({ height: scale(tick), label: tickLabel(tick) }))}
      marks={marks}
      // Above the plot, where they can't cover a mark. The last day's value is also its mark's name.
      above={
        <p
          aria-hidden={isLine}
          className="col-span-2 mb-3 flex items-center gap-2 text-sm text-ink"
        >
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
      }
    >
      {(shown) => (
        <>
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

          {isLine && shown !== null && <Crosshair left={x(shown)} />}
          {isLine && last && <Dot left={x(last.index)} bottom={y(last.value)} />}
          {isLine &&
            drawn
              .filter(({ index }) => index === shown)
              .map(({ index, value }) => <Dot key={index} left={x(index)} bottom={y(value)} />)}
        </>
      )}
    </Plot>
  );
}
