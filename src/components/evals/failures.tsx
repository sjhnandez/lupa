import { useLocale, useTranslations } from 'next-intl';
import type { ReactNode } from 'react';

import type { ClarifyDimension, ParseResult, UnsupportedReason } from '@/ai-contract/types';
import { describeSpec } from '@/core/describe';
import type { QuerySpec } from '@/core/spec';
import { DATASETS, describeDataset, type DatasetId } from '@/data/catalog';
import type { Expectation, ExplainFailure, ParseFailure } from '@/server/eval-report';

import { useFigures } from './figures';

/** What went wrong in an eval (plan 9.4): each failed case with what was expected and what came instead. */

/** One model's failures, closed until asked for: a model can have dozens. */
export function Failures({
  title,
  models,
}: {
  title: string;
  models: { model: string; items: ReactNode[] }[];
}) {
  const t = useTranslations('Evals.failures');
  const figures = useFigures();
  return (
    <>
      <h3 className="pt-4 font-semibold">{title}</h3>
      {models.every(({ items }) => items.length === 0) ? (
        <p>{t('none')}</p>
      ) : (
        models.map(({ model, items }) => {
          const summary = t('model', { model: figures.model(model), count: items.length });
          return items.length === 0 ? (
            <p key={model} className="px-4">
              {summary}
            </p>
          ) : (
            <details key={model} className="rounded-lg border border-hairline bg-card p-4">
              <summary className="min-h-6 cursor-pointer font-medium">{summary}</summary>
              <ul className="mt-2 divide-y divide-hairline">{items}</ul>
            </details>
          );
        })
      )}
    </>
  );
}

function Part({ name, children }: { name: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-ink-secondary">{name}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </>
  );
}

/** What every failure has: what it was about, where and how often it failed, and why. */
function Failure({
  heading,
  failure,
  children,
}: {
  heading: ReactNode;
  failure: ParseFailure | ExplainFailure;
  children: ReactNode;
}) {
  // i18n-keys: Evals.problems.error, Evals.problems.contract, Evals.problems.slow, Evals.problems.kind
  // i18n-keys: Evals.problems.reason, Evals.problems.result, Evals.problems.dimension
  // i18n-keys: Evals.problems.options, Evals.problems.unverified, Evals.problems.language
  // i18n-keys: Evals.problems.main_figure, Evals.problems.advice
  // i18n-keys: Evals.failures.where, Evals.failures.held, Evals.failures.why
  const t = useTranslations('Evals.failures');
  const problem = useTranslations('Evals.problems');
  const { data, day } = useFigures();
  const { id, dataset, today, failedRuns, runs, problems, error, split } = failure;
  return (
    <li className="py-4">
      <p className="font-medium break-words">{heading}</p>
      <p className="mt-1 text-sm text-ink-secondary">
        {t('where', {
          dataset: data(dataset),
          date: day(today),
          failed: failedRuns,
          runs,
        })}{' '}
        {split === 'test' && t('held')} <code className="break-all">{id}</code>
      </p>
      <dl className="mt-2 grid gap-x-4 gap-y-1 sm:grid-cols-[8rem_1fr]">
        <Part name={t('why')}>
          <ul>
            {problems.map(({ code, detail = code === 'error' ? error : undefined }, index) => (
              <li key={index}>
                {problem(code)}
                {detail != null && (
                  // The checks write their findings in English, and an advice phrase is the text's own.
                  <>
                    {' '}
                    <code lang={code === 'advice' ? failure.locale : 'en'}>{detail}</code>
                  </>
                )}
              </li>
            ))}
          </ul>
        </Part>
        {children}
      </dl>
    </li>
  );
}

/** The sentence under the controls (plan 4.5), in the reader's language. */
function useSentence(datasetId: DatasetId) {
  const locale = useLocale();
  const dataset = describeDataset(datasetId);
  return (spec: QuerySpec) => describeSpec(spec, locale, dataset).sentence;
}

/** An answer in words. What the app says when it asks back or declines is what a visitor would have read. */
function useAnswer(datasetId: DatasetId) {
  // i18n-keys: Ask.clarify.merchant, Ask.clarify.amount, Ask.clarify.account, Ask.clarify.period
  // i18n-keys: Ask.clarify.category, Ask.unsupported.off_topic, Ask.unsupported.action_request
  // i18n-keys: Ask.unsupported.unavailable_data, Ask.unsupported.other_currency, Ask.unsupported.unsafe
  // i18n-keys: Evals.answer.shows, Evals.answer.asks, Evals.answer.offers, Evals.answer.declines
  // i18n-keys: Evals.answer.quote
  const t = useTranslations('Evals.answer');
  const ask = useTranslations('Ask');
  const locale = useLocale();
  const sentence = useSentence(datasetId);

  const anyOf = (texts: readonly string[]) =>
    new Intl.ListFormat(locale, { type: 'disjunction' }).format(
      texts.map((text) => t('quote', { text })),
    );
  const asks = (dimension: ClarifyDimension, options: readonly QuerySpec[]) => {
    const question = t('asks', { question: ask(`clarify.${dimension}`) });
    return options.length === 0
      ? question
      : `${question} ${t('offers', { options: anyOf(options.map(sentence)) })}`;
  };
  const declines = (reasons: readonly UnsupportedReason[]) => {
    const { currency } = DATASETS[datasetId];
    return t('declines', {
      texts: anyOf(reasons.map((reason) => ask(`unsupported.${reason}`, { currency }))),
    });
  };

  return (answer: Expectation | ParseResult): string => {
    switch (answer.kind) {
      case 'query':
        return t('shows', { sentence: sentence(answer.spec) });
      case 'clarify': {
        const options = 'options' in answer ? answer.options : [answer.acceptable];
        return asks(
          answer.dimension,
          options.filter((option) => option !== undefined),
        );
      }
      case 'unsupported':
        return declines('reasons' in answer ? answer.reasons : [answer.reason]);
    }
  };
}

export function ParseFailureItem({ failure }: { failure: ParseFailure }) {
  const t = useTranslations('Evals.failures');
  const answer = useAnswer(failure.dataset);
  const { question, locale, expected, actual, diff } = failure;
  return (
    <Failure failure={failure} heading={<span lang={locale}>{question}</span>}>
      <Part name={t('expected')}>{answer(expected)}</Part>
      <Part name={t('actual')}>{actual ? answer(actual) : t('nothing')}</Part>
      {diff.length > 0 && (
        <Part name={t('differences')}>
          <ul>
            {diff.map((each) => (
              <li key={each.field}>
                {t.rich('difference', {
                  ...each,
                  code: (text) => <code className="break-words">{text}</code>,
                })}
              </li>
            ))}
          </ul>
        </Part>
      )}
    </Failure>
  );
}

export function ExplainFailureItem({ failure }: { failure: ExplainFailure }) {
  const t = useTranslations('Evals.failures');
  const sentence = useSentence(failure.dataset);
  const { spec, locale, figures, text } = failure;
  return (
    <Failure failure={failure} heading={sentence(spec)}>
      {figures.length > 0 && (
        <Part name={t('figures')}>
          <span lang={locale}>{figures.join(' / ')}</span>
        </Part>
      )}
      <Part name={t('actual')}>
        {text === null ? t('nothing') : <span lang={locale}>{text}</span>}
      </Part>
    </Failure>
  );
}
