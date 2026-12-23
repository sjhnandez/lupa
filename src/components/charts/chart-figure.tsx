'use client';

import { useTranslations } from 'next-intl';
import { useId, useState, type ReactNode } from 'react';

import { buttonClass } from '../explorer/field';
import { LoadBoundary } from '../explorer/load-boundary';

/** A chart with its heading, a sentence about it, and its values as a table on request (plan 7.12). */
export function ChartFigure({
  title,
  caption,
  chart,
  table,
}: {
  title: string;
  caption: string;
  chart: ReactNode;
  /** Its file loads the first time it is asked for. */
  table: ReactNode;
}) {
  const t = useTranslations('Charts');
  const id = useId();
  const [asTable, setAsTable] = useState(false);

  return (
    <figure
      aria-labelledby={id}
      className="grid gap-x-4 gap-y-3 rounded-lg border border-hairline bg-card p-4 sm:grid-cols-[1fr_auto]"
    >
      <figcaption>
        <h3 id={id} className="font-semibold">
          {title}
        </h3>
        <p className="mt-1 text-ink-secondary">{caption}</p>
      </figcaption>
      <div>
        <button
          type="button"
          aria-pressed={asTable}
          aria-describedby={id}
          onClick={() => {
            setAsTable(!asTable);
          }}
          className={`${buttonClass} text-sm aria-pressed:bg-page aria-pressed:underline`}
        >
          {t('asTable')}
        </button>
      </div>
      <div className="mt-1 min-w-0 sm:col-span-2">
        {asTable ? <LoadBoundary>{table}</LoadBoundary> : chart}
      </div>
    </figure>
  );
}
