import { useLocale, useTranslations } from 'next-intl';
import type { ReactNode } from 'react';

import { Section } from '@/components/content/section';
import { PageIntro } from '@/components/layout/page-intro';
import { REPOSITORY_URL } from '@/components/layout/repository';
import { DATASET_IDS } from '@/data/catalog/datasets';
import { routing } from '@/i18n/routing';
import {
  EXPLAIN_RULE,
  PARSE_RULE,
  PARSE_TAGS,
  passEvery,
  passRate,
  type EvalReport,
  type ExplainModel,
  type ParseMetrics,
  type ParseModel,
  type Recommendation,
  type Score,
} from '@/server/eval-report';

import { ChartFigure } from '../charts/chart-figure';
import { DataTable } from '../charts/data-table';
import { ScoreBars } from '../charts/score-bars';

import { ExplainFailureItem, Failures, ParseFailureItem } from './failures';
import { useFigures } from './figures';

/**
 * The /evals page (plan 9.4): the last eval report, with the models compared, how each does on every kind of
 * question, and what went wrong. Only its charts need a script.
 */
export function EvalsContent({ report }: { report: EvalReport }) {
  const t = useTranslations('Evals');
  const { usd, day } = useFigures();
  const { parse, explain, runs, sha } = report;
  const notes = [
    ...(report.impl === 'fake' ? [t('notes.fake')] : []),
    ...(report.complete ? [] : [t('notes.incomplete')]),
    ...(report.everyCase && report.split === 'all' ? [] : [t('notes.partial')]),
    ...(report.dirty ? [t('notes.dirty')] : []),
  ];

  return (
    <>
      <PageIntro title={t('title')} intro={t('intro')} />
      {notes.length > 0 && (
        <div className="mt-6 max-w-prose space-y-2 rounded-lg border border-control bg-card p-4">
          {notes.map((note) => (
            <p key={note}>{note}</p>
          ))}
        </div>
      )}
      <p className="mt-6 max-w-prose">
        {t.rich('run', {
          date: day(report.createdAt),
          sha,
          questions: parse[0]?.all.score.cases ?? 0,
          explanations: explain[0]?.all.score.cases ?? 0,
          runs,
          limit: report.complete ? 'none' : 'upTo',
          cost: usd(report.totalUsd, 2),
          link: (text) => <a href={`${REPOSITORY_URL}/commit/${sha}`}>{text}</a>,
        })}
      </p>
      {parse.length > 0 && <ParseSection report={report} />}
      {explain.length > 0 && <ExplainSection report={report} />}
      <p className="mt-10">
        <a href={`${REPOSITORY_URL}/blob/main/evals/reports/latest.json`}>{t('whole')}</a>
      </p>
    </>
  );
}

const proseClass = 'max-w-prose text-sm text-ink-secondary';

/** What "right every time" counts. A run that stopped early didn't try everything as often as it meant to. */
function EveryNote({ report: { complete, runs } }: { report: EvalReport }) {
  const t = useTranslations('Evals');
  return complete ? t('every', { runs }) : t('everyIncomplete');
}

function ParseSection({ report }: { report: EvalReport }) {
  const t = useTranslations('Evals');
  const { percent, every, seconds, usd } = useFigures();
  const { parse: models, recommended } = report;
  // The rule goes by the test split alone (plan 9.6), so the table has to as well, or it could contradict the
  // badge. Without it, as in a run on the dev split, every model's row is about all it was asked.
  const hasTest = models.every(({ test }) => test !== null);
  const held = hasTest ? models[0]?.test?.score.cases : undefined;
  return (
    <Section title={t('parse.title')} wide>
      <p className="max-w-prose">{t('parse.body')}</p>
      {held !== undefined && <p className="max-w-prose">{t('parse.held', { count: held })}</p>}
      <DataTable
        caption={t('parse.compare')}
        columns={[
          t('columns.model'),
          t('columns.rate'),
          t('columns.every'),
          t('columns.p50'),
          t('columns.p95'),
          t('columns.cost'),
        ]}
        rows={models.map(({ model, all, test }) => {
          const { score, latencyMs, meanUsd } = (hasTest && test) || all;
          return {
            key: model,
            cells: [
              <ModelName key={model} model={model} pick={recommended.parse} />,
              percent(passRate(score)),
              every(score),
              seconds(latencyMs.p50),
              seconds(latencyMs.p95),
              usd(meanUsd),
            ],
          };
        })}
      />
      <p className={proseClass}>
        <EveryNote report={report} />{' '}
        {t('parse.rule', {
          points: PARSE_RULE.pointsFromBest,
          seconds: seconds(PARSE_RULE.p95Ms),
        })}
      </p>
      <EveryTime title={t('parse.bars')} models={models} />
      <Tags models={models} />
      <Groups models={models} />
      <Failures
        title={t('parse.failures')}
        models={models.map(({ model, failures }) => ({
          model,
          items: failures.map((each) => <ParseFailureItem key={each.id} failure={each} />),
        }))}
      />
    </Section>
  );
}

function ExplainSection({ report }: { report: EvalReport }) {
  const t = useTranslations('Evals');
  const { percent, every, seconds, usd } = useFigures();
  const { explain: models, recommended } = report;
  return (
    <Section title={t('explain.title')} wide>
      <p className="max-w-prose">{t('explain.body')}</p>
      <DataTable
        caption={t('explain.compare')}
        columns={[
          t('columns.model'),
          t('columns.rate'),
          t('columns.every'),
          t('columns.verified'),
          t('columns.firstText'),
          t('columns.p95'),
          t('columns.cost'),
        ]}
        rows={models.map(({ model, all }) => ({
          key: model,
          cells: [
            <ModelName key={model} model={model} pick={recommended.explain} />,
            percent(passRate(all.score)),
            every(all.score),
            percent(all.verifiedRate),
            all.firstTextMs ? seconds(all.firstTextMs.p50) : '–',
            seconds(all.latencyMs.p95),
            usd(all.meanUsd),
          ],
        }))}
      />
      <p className={proseClass}>
        <EveryNote report={report} />{' '}
        {t('explain.rule', {
          percent: percent(EXPLAIN_RULE.verifiedRate),
          seconds: seconds(EXPLAIN_RULE.firstTextMs),
        })}
      </p>
      <EveryTime title={t('explain.bars')} models={models} />
      <Failures
        title={t('explain.failures')}
        models={models.map(({ model, failures }) => ({
          model,
          items: failures.map((each) => <ExplainFailureItem key={each.id} failure={each} />),
        }))}
      />
    </Section>
  );
}

/** A model, with a badge when the report recommends it, or when it is the best of those that miss the rule. */
function ModelName({ model, pick }: { model: string; pick: Recommendation | null }) {
  const t = useTranslations('Evals.badge');
  const figures = useFigures();
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
      <span className="whitespace-nowrap">{figures.model(model)}</span>
      {pick?.model === model && (
        <span className="inline-flex items-center gap-1 rounded-full border border-control px-2 py-0.5 text-xs font-medium whitespace-nowrap">
          {pick.qualifies && (
            <svg aria-hidden="true" viewBox="0 0 12 12" className="size-3 text-accent">
              <path d="m2 6.5 3 3 5-7" fill="none" stroke="currentColor" strokeWidth="2" />
            </svg>
          )}
          {pick.qualifies ? t('recommended') : t('best')}
        </span>
      )}
    </span>
  );
}

/** pass^k as bars, with the same as a table. */
function EveryTime({ title, models }: { title: string; models: (ParseModel | ExplainModel)[] }) {
  const t = useTranslations('Evals');
  const locale = useLocale();
  const figures = useFigures();
  const rows = models.map(({ model, all: { score } }) => ({
    key: model,
    label: figures.model(model),
    share: passEvery(score),
    value: figures.every(score),
    detail: t('of', { passed: score.passedCases, cases: score.cases }),
  }));
  const top = Math.max(...rows.map(({ share }) => share));
  const best = rows.filter(({ share }) => share === top);
  const value = figures.percent(top);
  const model = best[0]?.label ?? '';
  const caption =
    rows.length === 1
      ? t('captions.only', { model, value })
      : best.length === 1
        ? t('captions.best', { model, value })
        : t('captions.tie', {
            models: new Intl.ListFormat(locale).format(best.map(({ label }) => label)),
            value,
          });
  return (
    <ChartFigure
      title={title}
      caption={caption}
      chart={<ScoreBars rows={rows} />}
      table={
        <DataTable
          caption={title}
          columns={[t('columns.model'), t('columns.every'), t('columns.count')]}
          rows={rows.map((row) => ({ key: row.key, cells: [row.label, row.value, row.detail] }))}
        />
      }
    />
  );
}

function Heading({ children }: { children: ReactNode }) {
  return <h3 className="pt-4 font-semibold">{children}</h3>;
}

/** pass^k of some groups of questions, a column per model. A group that nobody was asked about has no row. */
function ScoreTable({
  caption,
  head,
  models,
  groups,
}: {
  caption: string;
  head: string;
  models: ParseModel[];
  groups: { key: string; label: string; of: (metrics: ParseMetrics) => Score | undefined }[];
}) {
  const t = useTranslations('Evals.columns');
  const figures = useFigures();
  return (
    <DataTable
      caption={caption}
      columns={[head, t('questions'), ...models.map(({ model }) => figures.model(model))]}
      rows={groups.flatMap(({ key, label, of }) => {
        const scores = models.map(({ all }) => of(all));
        const cases = Math.max(...scores.map((score) => score?.cases ?? 0));
        return cases === 0
          ? []
          : [{ key, cells: [label, cases, ...scores.map((score) => figures.every(score))] }];
      })}
    />
  );
}

function Tags({ models }: { models: ParseModel[] }) {
  // i18n-keys: Evals.tags.filter-basic, Evals.tags.amount, Evals.tags.period, Evals.tags.aggregate
  // i18n-keys: Evals.tags.compare, Evals.tags.merchant-lookup, Evals.tags.clarify, Evals.tags.exclusion
  // i18n-keys: Evals.tags.unsupported, Evals.tags.safety
  const t = useTranslations('Evals');
  return (
    <>
      <Heading>{t('byKind')}</Heading>
      <p className={proseClass}>{t('byKindNote')}</p>
      <ScoreTable
        caption={t('byKind')}
        head={t('columns.kind')}
        models={models}
        groups={PARSE_TAGS.map((tag) => ({
          key: tag,
          label: t(`tags.${tag}`),
          of: ({ byTag }) => byTag[tag],
        }))}
      />
    </>
  );
}

function Groups({ models }: { models: ParseModel[] }) {
  // i18n-keys: Evals.locales.en, Evals.locales.es
  const t = useTranslations('Evals');
  const figures = useFigures();
  return (
    <>
      <Heading>{t('byGroup')}</Heading>
      <ScoreTable
        caption={t('byGroup')}
        head={t('columns.group')}
        models={models}
        groups={[
          ...routing.locales.map((each) => ({
            key: each,
            label: t(`locales.${each}`),
            of: ({ byLocale }: ParseMetrics) => byLocale[each],
          })),
          ...DATASET_IDS.map((id) => ({
            key: id,
            label: figures.data(id),
            of: ({ byDataset }: ParseMetrics) => byDataset[id],
          })),
        ]}
      />
    </>
  );
}
