'use client';

import { range } from 'd3-array';
import { scaleLinear } from 'd3-scale';
import { useTranslations } from 'next-intl';
import type { PointerEvent, ReactNode } from 'react';

import { Tooltip, type TooltipContent } from './tooltip';
import { useMarks } from './use-marks';

/**
 * The frame of a chart over time: the axes, the grid, one mark after another that the keyboard and the
 * pointer can read, and their tooltip (plan 7.12). Positions are percentages, so it fits any width without
 * measuring, in the server's HTML too. The SVG holds only what can stretch; text and dots are HTML on top.
 */

/** "nov de 2025" fits under a chart three times on a phone. "18 de nov de 2025" does not. */
const LONG_NAME = 11;

/** More marks than this aren't all in the page: a year and a half of days is 548. */
const ALL_MARKS = 100;

/** A column: at most 24 px, and 2 px from the next. */
export const COLUMN = 'min(24px, calc(100% - 2px))';

/** From 0 to a round number at or above `highest`, as a percentage of the height. */
export const heightScale = (highest: number) =>
  scaleLinear()
    .domain([0, highest || 1])
    .nice(4)
    .range([0, 100]);

/** The middle of a mark's place, as a percentage of the width. */
export const middle = (index: number, count: number) => ((index + 0.5) / count) * 100;

/** At most `most` positions, evenly spread, with the first and the last. */
function spread(count: number, most: number): Set<number> {
  if (count <= most) return new Set(range(count));
  return new Set(range(most).map((i) => Math.round((i * (count - 1)) / (most - 1))));
}

export type PlotMark = {
  key: string;
  /** What is under it on the axis, when there is room. */
  tick: string;
  /** What a screen reader says of it. A function, like the tooltip: most of 548 days are never asked. */
  name: () => string;
  tooltip: () => TooltipContent;
};

export function Plot({
  label,
  above,
  ticks,
  marks,
  children,
}: {
  /** What the chart is, and how to move in it. */
  label: string;
  /** The legend or the labels, where they can't cover a mark. */
  above?: ReactNode;
  /** The grid's lines, with their height as a percentage. */
  ticks: { height: number; label: string }[];
  marks: PlotMark[];
  /** What is drawn, given the mark that shows its tooltip. */
  children: (shown: number | null) => ReactNode;
}) {
  const t = useTranslations('Charts');
  const count = marks.length;
  const hasAll = count <= ALL_MARKS;
  const { root, current, shown, show, leave, mark } = useMarks(count, count - 1);
  const x = (index: number) => middle(index, count);
  const widest = ticks.reduce((a, b) => (b.label.length > a.length ? b.label : a), '');
  const isLong = marks.some(({ tick }) => tick.length > LONG_NAME);
  const onPhone = spread(count, isLong ? 2 : 3);
  const onDesktop = spread(count, isLong ? 4 : 6);
  const at = shown === null ? undefined : marks[shown];
  /** To the nearest mark. A tap presses without moving. */
  const follow = ({ clientX, currentTarget }: PointerEvent) => {
    const box = currentTarget.getBoundingClientRect();
    const index = Math.floor(((clientX - box.left) / box.width) * count);
    show(Math.max(0, Math.min(count - 1, index)));
  };

  return (
    <div className="grid grid-cols-[auto_1fr] gap-x-2 text-xs text-ink-secondary tabular-nums">
      {above}
      <div className="relative" aria-hidden="true">
        <span className="invisible">{widest}</span>
        {ticks.map((tick) => (
          <span
            key={tick.height}
            className="absolute end-0 translate-y-1/2 whitespace-nowrap"
            style={{ bottom: `${tick.height}%` }}
          >
            {tick.label}
          </span>
        ))}
      </div>
      <div
        ref={root}
        role="group"
        aria-label={hasAll ? label : `${label} ${t('long')}`}
        // A finger that moves sideways reads the chart; up and down still scrolls the page.
        className="relative h-56 touch-pan-y"
        onPointerDown={follow}
        onPointerMove={follow}
        onPointerLeave={leave}
      >
        {ticks.map(({ height }) => (
          <div
            key={height}
            className={`absolute inset-x-0 border-t ${height === 0 ? 'border-axis' : 'border-grid forced-colors:opacity-40'}`}
            style={{ bottom: `${height}%` }}
          />
        ))}

        {children(shown)}

        {/* A screen reader can read through all of them, or be told where they are. */}
        {marks.map(({ key, name }, index) =>
          !hasAll && Math.abs(index - current) > 1 ? null : (
            <div
              key={key}
              role="img"
              aria-label={name()}
              {...mark(index)}
              className="pointer-events-none absolute inset-y-0 -translate-x-1/2 rounded-md"
              style={{ left: `${x(index)}%`, width: `max(24px, ${100 / count}%)` }}
            />
          ),
        )}
        {shown !== null && at && (
          <Tooltip
            {...at.tooltip()}
            className="absolute top-full z-10"
            style={{ left: `${x(shown)}%`, transform: `translateX(-${x(shown)}%)` }}
          />
        )}
      </div>
      <div className="relative col-start-2 mt-1 h-5" aria-hidden="true">
        {marks.map(({ key, tick }, index) =>
          onPhone.has(index) || onDesktop.has(index) ? (
            <span
              key={key}
              className={`absolute whitespace-nowrap ${
                onPhone.has(index) ? (onDesktop.has(index) ? '' : 'sm:hidden') : 'hidden sm:block'
              }`}
              style={{ left: `${x(index)}%`, transform: `translateX(-${x(index)}%)` }}
            >
              {tick}
            </span>
          ) : null,
        )}
      </div>
    </div>
  );
}

/** Where the pointer or the focus is on a line. */
export function Crosshair({ left }: { left: number }) {
  return (
    <div
      aria-hidden="true"
      className="absolute inset-y-0 border-s border-control"
      style={{ left: `${left}%` }}
    />
  );
}

/** A point of a line, ringed so that it stays clear of what it is on. */
export function Dot({
  left,
  bottom,
  className = 'bg-accent',
}: {
  left: number;
  bottom: number;
  className?: string;
}) {
  return (
    <div
      aria-hidden="true"
      className={`absolute size-2.5 -translate-x-1/2 translate-y-1/2 rounded-full ring-2 ring-card ${className}`}
      style={{ left: `${left}%`, bottom: `${bottom}%` }}
    />
  );
}
