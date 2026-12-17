import { useLocale } from 'next-intl';

import type { FormatDataset } from '@/core/format';
import type { QueryAnswer } from '@/server/answer-query';

import { ChangeArrow } from '../charts/change';

import { formatMeasure } from './measure';
import { useTotals } from './totals';

/** The totals every view has, each against the period before when there is one to compare (plan 7.6). */
export function StatTiles({ answer, dataset }: { answer: QueryAnswer; dataset: FormatDataset }) {
  const locale = useLocale();
  const { view } = answer.result;
  // An ungrouped comparison has large tiles of its own. A number in them isn't said twice.
  const compared =
    view.kind === 'compare' && view.items === null
      ? formatMeasure(view.current.value, view.unit, locale, dataset)
      : null;
  const totals = useTotals(answer, dataset).filter(({ value }) => value !== compared);
  if (totals.length === 0) return null;
  return (
    <dl className="mt-4 flex flex-wrap gap-3">
      {totals.map(({ label, value, change }) => (
        <div
          key={label}
          className="min-w-40 flex-1 rounded-lg border border-hairline bg-card p-4 sm:max-w-64"
        >
          <dt className="text-sm text-ink-secondary">{label}</dt>
          <dd className="mt-1 text-2xl font-semibold tracking-tight">{value}</dd>
          {change && (
            <dd className="mt-1 text-sm">
              <ChangeArrow change={change.change} tone={change.tone} /> {change.text}
            </dd>
          )}
        </div>
      ))}
    </dl>
  );
}
