'use client';

import { useTranslations } from 'next-intl';

import type { UsageDay } from '@/server/usage-types';

import { COLUMN, heightScale, Plot } from '../charts/plot';
import { useNumbers } from '../numbers';

import { answersOf, rangeOf } from './days';

/**
 * Where an answer came from, from the bottom of a column up. Any two of the colours can touch, since a day may
 * lack one, and any two were validated (docs/design/palette-check.md). In forced colours, where all three
 * would be the same, they are full, hollow and striped.
 */
const SOURCES = [
  { key: 'live', fill: 'bg-accent', line: 'border-accent' },
  {
    key: 'cache',
    fill: 'bg-series-2 forced-colors:border-2 forced-colors:border-ink forced-colors:bg-card',
    line: 'border-series-2',
  },
  {
    key: 'recorded',
    fill: 'bg-series-3 forced-colors:border forced-colors:border-ink forced-colors:bg-[repeating-linear-gradient(45deg,CanvasText_0_2px,Canvas_2px_5px)] forced-colors:[forced-color-adjust:none]',
    line: 'border-series-3',
  },
] as const;

/** Answers per day, stacked by where they came from (plan 10.5). */
export function AnswerColumns({ days }: { days: UsageDay[] }) {
  // i18n-keys: Stats.sources.live, Stats.sources.cache, Stats.sources.recorded
  const t = useTranslations('Stats');
  const charts = useTranslations('Charts');
  const { count, shortDay } = useNumbers();
  const range = rangeOf(days);
  const scale = heightScale(Math.max(...days.map(answersOf)));
  const ticks = scale.ticks(4).filter((tick) => Number.isInteger(tick));

  return (
    <Plot
      label={charts('columns')}
      ticks={ticks.map((tick) => ({ height: scale(tick), label: count(tick) }))}
      above={
        <ul
          aria-label={charts('legend')}
          className="col-span-2 mb-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-ink"
        >
          {SOURCES.map(({ key, fill }) => (
            <li key={key} className="flex items-center gap-2">
              <span className={`size-3 rounded-[2px] ${fill}`} />
              {t(`sources.${key}`)}
            </li>
          ))}
        </ul>
      }
      marks={days.map((each, index) => {
        const day = shortDay(each.day, range);
        const isToday = index === days.length - 1;
        return {
          key: each.day,
          tick: day,
          name: () =>
            t('answers.mark', {
              day: isToday ? `${day} (${t('soFar')})` : day,
              count: answersOf(each),
              live: count(each.live),
              cache: count(each.cache),
              recorded: count(each.recorded),
            }),
          tooltip: () => ({
            value: t('answers.count', { count: answersOf(each) }),
            label: day,
            series: SOURCES.map(({ key, line }) => ({
              name: t(`sources.${key}`),
              value: count(each[key]),
              line,
            })),
            details: isToday ? [t('soFar')] : [],
          }),
        };
      })}
    >
      {(shown) =>
        days.map((each, index) => (
          <div
            key={each.day}
            className="absolute inset-y-0 flex justify-center"
            style={{ left: `${(index / days.length) * 100}%`, width: `${100 / days.length}%` }}
          >
            <div className="relative h-full" style={{ width: COLUMN }}>
              {partsOf(each).map(({ key, fill, below, value, top }) => (
                <div
                  key={key}
                  data-part={key}
                  className={`absolute inset-x-0 ${fill} ${top ? 'rounded-t-[4px]' : ''}`}
                  style={{
                    bottom: `${scale(below)}%`,
                    // 2 px of the card show before the part above.
                    height: `max(1px, ${scale(value)}%${top ? '' : ' - 2px'})`,
                  }}
                />
              ))}
              {shown === index && answersOf(each) > 0 && (
                <div
                  className="absolute inset-x-0 bottom-0 rounded-t-[4px] outline-2 outline-offset-1 outline-ink"
                  style={{ height: `${scale(answersOf(each))}%` }}
                />
              )}
            </div>
          </div>
        ))
      }
    </Plot>
  );
}

/** The parts of a column that aren't zero, each with what is below it. */
function partsOf(day: UsageDay) {
  const parts = SOURCES.filter(({ key }) => day[key] > 0);
  return parts.map((part, i) => ({
    ...part,
    value: day[part.key],
    below: parts.slice(0, i).reduce((sum, { key }) => sum + day[key], 0),
    top: i === parts.length - 1,
  }));
}
