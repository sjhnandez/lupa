'use client';

import { useLocale, useTranslations } from 'next-intl';
import type { ReactNode } from 'react';

import { formatLongDate, intlLocale } from '@/core/format';
import type { QuerySpec } from '@/core/spec';
import type { Dataset } from '@/data/catalog/types';
import type { AnswerMeta } from '@/server/ai-meta';
import type { QueryAnswer } from '@/server/answer-query';

const codeClass =
  'mt-1 overflow-x-auto rounded-md border border-hairline bg-card p-3 font-mono text-sm whitespace-pre-wrap break-words';

function Row({ name, children }: { name: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-ink-secondary">{name}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </>
  );
}

/**
 * "How this was answered" (plan 4.2, 4.5): what the AI took, the query it chose and the SQL that code made
 * of it. A view set by hand has the last two.
 */
export function HowAnswered({
  spec,
  sql,
  asked,
  isEdited,
  dataset,
}: {
  spec: QuerySpec;
  sql: QueryAnswer['sql'];
  /** The question behind the view, or null when there was none. */
  asked: { question: string; meta: AnswerMeta } | null;
  /** The visitor has changed the view since the AI answered. */
  isEdited: boolean;
  dataset: Dataset;
}) {
  // i18n-keys: Ask.how.live, Ask.how.cache
  const t = useTranslations('Ask.how');
  const locale = useLocale();
  const tag = intlLocale(locale, dataset);
  const number = (value: number, options?: Intl.NumberFormatOptions) =>
    new Intl.NumberFormat(tag, options).format(value);

  const about = ({ question, meta }: NonNullable<typeof asked>) => {
    const { source, model, tokens, costUsd, latencyMs, toolCalls, recordedOn } = meta;
    const isRecorded = source === 'recorded' && recordedOn !== undefined;
    return (
      <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
        <Row name={t('question')}>{question}</Row>
        <Row name={t('source')}>
          {isRecorded
            ? t('recorded', { model, date: formatLongDate(recordedOn, locale, dataset) })
            : t(source)}
        </Row>
        <Row name={t('model')}>{model}</Row>
        <Row name={t('tokens')}>
          {t('tokensValue', { input: number(tokens.input), output: number(tokens.output) })}
          {tokens.cacheRead + tokens.cacheWrite > 0 && (
            <>
              {'; '}
              {t('cached', { read: number(tokens.cacheRead), write: number(tokens.cacheWrite) })}
            </>
          )}
        </Row>
        <Row name={t('cost')}>
          {number(costUsd, { style: 'currency', currency: 'USD', maximumFractionDigits: 4 })}
        </Row>
        <Row name={t('latency')}>
          {t('seconds', { seconds: number(latencyMs / 1000, { maximumFractionDigits: 1 }) })}
        </Row>
        <Row name={t('tools')}>
          {toolCalls.length === 0 ? (
            t('noTools')
          ) : (
            <ul>
              {toolCalls.map(({ name, input, resultCount }, index) => (
                <li key={index}>
                  {t('tool', { name, input: JSON.stringify(input), count: resultCount })}
                </li>
              ))}
            </ul>
          )}
        </Row>
      </dl>
    );
  };

  return (
    <details className="mt-6 rounded-lg border border-hairline p-4">
      <summary className="min-h-6 cursor-pointer font-medium">{t('title')}</summary>
      {asked ? about(asked) : <p className="mt-3">{t('byHand')}</p>}
      {asked && isEdited && <p className="mt-3">{t('edited')}</p>}
      <h3 className="mt-4 font-medium">{t('spec')}</h3>
      <pre className={codeClass}>{JSON.stringify(spec, null, 2)}</pre>
      <h3 className="mt-4 font-medium">{t('sql')}</h3>
      <pre className={codeClass}>{sql.text}</pre>
      {sql.params.length > 0 && (
        <p className="mt-2 text-sm break-words">
          {t('params', { params: sql.params.map((value) => JSON.stringify(value)).join(', ') })}
        </p>
      )}
    </details>
  );
}
