'use client';

import { useTranslations } from 'next-intl';

import { Tooltip } from './tooltip';
import { useMarks } from './use-marks';

export type ScoreBar = {
  key: string;
  label: string;
  /** From 0 to 1. */
  share: number;
  /** The share as text. */
  value: string;
  /** What it is a share of: "111 of 120". */
  detail: string;
};

/**
 * Shares of a whole, one bar each in one colour, on a track that ends at 100%. The rows keep the order they
 * come in. Plain HTML, and each row reacts as a whole, as in BreakdownBars.
 */
export function ScoreBars({ rows }: { rows: ScoreBar[] }) {
  const t = useTranslations('Charts');
  const { root, shown, mark, area } = useMarks(rows.length, 0);

  return (
    <div ref={root} role="group" aria-label={t('bars')}>
      {rows.map(({ key, label, share, value, detail }, index) => (
        // The bar's name says all of this, so the parts are hidden from screen readers.
        <div key={key} {...area(index)} className="relative">
          <div
            role="img"
            aria-label={t('score', { label, value, detail })}
            {...mark(index)}
            className="grid gap-x-3 rounded-md py-1.5 hover:bg-page sm:grid-cols-[11rem_1fr] sm:items-center"
          >
            <span className="text-sm break-words">{label}</span>
            <span className="flex min-h-5 items-center gap-3">
              <span className="h-5 flex-1 rounded-e-[4px] bg-accent/15 forced-colors:border forced-colors:bg-card">
                <span
                  className="block h-full rounded-e-[4px] bg-accent"
                  style={{ width: `${share * 100}%` }}
                />
              </span>
              <span className="w-14 text-end text-sm whitespace-nowrap tabular-nums">{value}</span>
            </span>
          </div>
          {shown === index && (
            <Tooltip
              value={value}
              label={label}
              details={[detail]}
              className="absolute end-0 top-full z-10"
            />
          )}
        </div>
      ))}
    </div>
  );
}
