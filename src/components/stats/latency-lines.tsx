'use client';

import { line as linePath } from 'd3-shape';
import { useTranslations } from 'next-intl';

import type { UsageDay } from '@/server/usage-types';

import { Crosshair, Dot, heightScale, middle, Plot } from '../charts/plot';
import { useNumbers } from '../numbers';

import { rangeOf } from './days';

/**
 * The two percentiles, in two steps of the blue that stands for new answers in the chart above: the pair
 * validated for the two periods of a comparison (docs/design/palette-check.md). In forced colours, where
 * both lines have the same one, the upper is dashed.
 */
const LINES = [
  {
    key: 'p95',
    stroke: 'stroke-previous forced-colors:[stroke-dasharray:6_4]',
    line: 'border-previous forced-colors:border-dashed',
    dot: 'bg-previous',
  },
  {
    key: 'p50',
    stroke: 'stroke-current-period',
    line: 'border-current-period',
    dot: 'bg-current-period',
  },
] as const;

type Point = { index: number; ms: number | null };

/** How long new answers took, by day: half of them, and all but the slowest 5% (plan 10.5). */
export function LatencyLines({ days }: { days: UsageDay[] }) {
  // i18n-keys: Stats.latency.p50, Stats.latency.p95
  const t = useTranslations('Stats');
  const charts = useTranslations('Charts');
  const { seconds, shortDay } = useNumbers();
  const range = rangeOf(days);
  const count = days.length;
  // At least a second, so that no two labels of the axis are the same.
  const scale = heightScale(Math.max(1, ...days.map(({ latency }) => (latency?.p95 ?? 0) / 1000)));
  const x = (index: number) => middle(index, count);
  const y = (ms: number) => scale(ms / 1000);
  const path = linePath<Point>()
    .defined(({ ms }) => ms !== null)
    .x(({ index }) => x(index))
    .y(({ ms }) => 100 - y(ms ?? 0));
  const last = days.findLastIndex(({ latency }) => latency !== null);
  const end = days[last];

  return (
    <Plot
      label={charts('line')}
      ticks={scale.ticks(4).map((tick) => ({ height: scale(tick), label: seconds(tick * 1000) }))}
      // The ends of the lines have their values here, where they can't cover each other.
      above={
        <div className="col-span-2 mb-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-ink">
          <ul aria-label={charts('legend')} className="flex flex-wrap gap-x-5 gap-y-1">
            {LINES.map(({ key, line }) => (
              <li key={key} className="flex items-center gap-2">
                <span className={`w-5 border-t-2 ${line}`} />
                {t(`latency.${key}`)}
                {end?.latency && <span className="font-semibold">{seconds(end.latency[key])}</span>}
              </li>
            ))}
          </ul>
          {end && (
            <p className="text-ink-secondary">
              {t('latency.on', { day: shortDay(end.day, range) })}
            </p>
          )}
        </div>
      }
      marks={days.map(({ day: date, latency }, index) => {
        const day = shortDay(date, range);
        const isToday = index === count - 1;
        const named = isToday ? `${day} (${t('soFar')})` : day;
        return {
          key: date,
          tick: day,
          name: () =>
            latency
              ? t('latency.mark', {
                  day: named,
                  p50: seconds(latency.p50),
                  p95: seconds(latency.p95),
                  count: latency.answers,
                })
              : t('latency.markEmpty', { day: named }),
          tooltip: () => ({
            value: t('latency.count', { count: latency?.answers ?? 0 }),
            label: day,
            series: latency
              ? LINES.map(({ key, line }) => ({
                  name: t(`latency.${key}`),
                  value: seconds(latency[key]),
                  line,
                }))
              : [],
            details: isToday ? [t('soFar')] : [],
          }),
        };
      })}
    >
      {(shown) => (
        <>
          {shown !== null && <Crosshair left={x(shown)} />}
          <svg
            aria-hidden="true"
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            className="absolute inset-0 size-full overflow-visible"
          >
            {LINES.map(({ key, stroke }) => {
              const points = days.map(({ latency }, index) => ({
                index,
                ms: latency?.[key] ?? null,
              }));
              return (
                <path
                  key={key}
                  d={path(points) ?? ''}
                  fill="none"
                  className={stroke}
                  strokeWidth={2}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  vectorEffect="non-scaling-stroke"
                />
              );
            })}
          </svg>
          {LINES.map(({ key, dot }) =>
            days.map(({ day, latency }, index) => {
              // A line needs two days: one between two without answers would not be seen.
              const alone = !days[index - 1]?.latency && !days[index + 1]?.latency;
              return latency && (alone || index === last || index === shown) ? (
                <Dot
                  key={`${key} ${day}`}
                  left={x(index)}
                  bottom={y(latency[key])}
                  className={dot}
                />
              ) : null;
            }),
          )}
        </>
      )}
    </Plot>
  );
}
