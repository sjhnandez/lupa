import { useLocale, useTranslations } from 'next-intl';

import type { FormatDataset } from '@/core/format';
import type { QueryAnswer } from '@/server/answer-query';

import { BreakdownTable } from './breakdown-table';
import { formatMeasure } from './measure';
import { useTotals } from './totals';

/**
 * What an answer covers, its figure or groups, and the totals every view has. M2.4 turns the totals into
 * stat tiles and adds the views that only say they are missing.
 */
export function AnswerSummary({
  answer,
  dataset,
}: {
  answer: QueryAnswer;
  dataset: FormatDataset;
}) {
  const t = useTranslations('Explorer.summary');
  const locale = useLocale();
  const totals = useTotals(answer, dataset);
  const { stats, view } = answer.result;
  const { sentence } = answer.interpretation;

  return (
    <>
      <p className="text-lg font-medium">{sentence}</p>
      {totals.length === 0 ? (
        <p className="mt-4">{t('empty')}</p>
      ) : (
        <>
          <p className="mt-1 text-ink-secondary">{stats.days?.label}</p>
          {view.kind === 'total' && (
            <p className="mt-4 text-5xl font-semibold tracking-tight">
              {formatMeasure(view.value, view.unit, locale, dataset)}
            </p>
          )}
          <dl className="mt-4 flex flex-wrap gap-3">
            {totals.map(({ label, value }) => (
              <div
                key={label}
                className="min-w-40 flex-1 rounded-lg border border-hairline bg-card p-4 sm:flex-none"
              >
                <dt className="text-sm text-ink-secondary">{label}</dt>
                <dd className="mt-1 text-2xl font-semibold tracking-tight">{value}</dd>
              </div>
            ))}
          </dl>
          {view.kind === 'breakdown' && (
            <BreakdownTable view={view} caption={sentence} dataset={dataset} />
          )}
          {view.kind !== 'breakdown' && view.kind !== 'total' && (
            <p className="mt-4 text-ink-secondary">{t('notYet')}</p>
          )}
        </>
      )}
    </>
  );
}
