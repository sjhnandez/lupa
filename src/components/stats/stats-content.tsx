import { useTranslations } from 'next-intl';
import { Fragment, useId, type ReactNode } from 'react';

import { Section } from '@/components/content/section';
import { PageIntro } from '@/components/layout/page-intro';
import {
  isLoggedResult,
  USAGE_DAYS,
  USAGE_KEPT_MINUTES,
  type Usage,
  type UsageDay,
} from '@/server/usage-types';

import { ChartFigure } from '../charts/chart-figure';
import { DataTable, NoValue } from '../charts/data-table';
import { useNumbers } from '../numbers';

import { AnswerColumns } from './answer-columns';
import { answersOf, rangeOf } from './days';
import { LatencyLines } from './latency-lines';

/**
 * The /stats page (plan 10.5): how much Lupa was asked, how long answers took, and what they cost. `usage` is
 * null when the numbers can't be read. Only its charts need a script.
 */
export function StatsContent({ usage }: { usage: Usage | null }) {
  const t = useTranslations('Stats');
  return (
    <>
      <PageIntro title={t('title')} intro={t('intro', { minutes: USAGE_KEPT_MINUTES })} />
      {usage ? (
        <Numbers usage={usage} />
      ) : (
        <p role="alert" className="mt-6 max-w-prose rounded-lg border border-control bg-card p-4">
          {t('failed')}
        </p>
      )}
    </>
  );
}

function Numbers({ usage }: { usage: Usage }) {
  const t = useTranslations('Stats');
  const { days, questions, results } = usage;
  return (
    <>
      <Tiles usage={usage} />
      <Budget budget={usage.budget} />
      <Section title={t('byDay')} wide>
        {questions.total === 0 ? (
          <p className="max-w-prose">{t('none', { days: USAGE_DAYS })}</p>
        ) : answersOf(questions) === 0 ? (
          <p className="max-w-prose">{t('answers.none')}</p>
        ) : (
          <>
            <AnswersByDay days={days} />
            {usage.latency ? (
              <LatencyByDay days={days} latency={usage.latency} />
            ) : (
              <p className="max-w-prose">{t('latency.none')}</p>
            )}
          </>
        )}
      </Section>
      {results.length > 0 && <Results results={results} />}
    </>
  );
}

function Tiles({ usage: { questions, latency } }: { usage: Usage }) {
  const t = useTranslations('Stats.tiles');
  const { count, percent, seconds } = useNumbers();
  const { total, unanswered, recorded, cache } = questions;
  const answered = answersOf(questions);
  return (
    <dl className="mt-6 flex flex-wrap gap-3">
      <Tile label={t('questions', { days: USAGE_DAYS })} value={count(total)}>
        {unanswered > 0 && t('questionsDetail', { count: count(unanswered) })}
      </Tile>
      <Tile
        label={t('free')}
        value={percent(answered === 0 ? null : (recorded + cache) / answered)}
      >
        {answered > 0 && t('freeDetail', { recorded, cache })}
      </Tile>
      <Tile label={t('latency')} value={latency ? seconds(latency.p50) : '–'}>
        {latency && t('latencyDetail', { count: latency.answers })}
      </Tile>
    </dl>
  );
}

function Tile({ label, value, children }: { label: string; value: string; children?: ReactNode }) {
  return (
    <div className="min-w-56 flex-1 rounded-lg border border-hairline bg-card p-4 sm:max-w-80">
      <dt className="text-sm text-ink-secondary">{label}</dt>
      <dd className="mt-1 text-2xl font-semibold tracking-tight">
        {value === '–' ? <NoValue /> : value}
      </dd>
      {children && <dd className="mt-1 text-sm">{children}</dd>}
    </div>
  );
}

/** The fill says how bad it is, on a track of the same colour. The words below it say the same. */
const METER = {
  available: { fill: 'bg-accent', track: 'bg-accent/15' },
  low: { fill: 'bg-warning', track: 'bg-warning/25' },
  // Back tomorrow, however much of the month is left.
  day_exhausted: { fill: 'bg-warning', track: 'bg-warning/25' },
  month_exhausted: { fill: 'bg-critical', track: 'bg-critical/20' },
} as const;

/** This month's budget as a meter (plan 10.5). */
function Budget({ budget: { month, usedUsd, capUsd, state } }: { budget: Usage['budget'] }) {
  // i18n-keys: Stats.budget.available, Stats.budget.low
  // i18n-keys: Stats.budget.day_exhausted, Stats.budget.month_exhausted
  const t = useTranslations('Stats.budget');
  const { usd, percent, month: monthName } = useNumbers();
  const id = useId();
  const share = capUsd > 0 ? Math.min(1, usedUsd / capUsd) : 1;
  const { fill, track } = METER[state];
  const amounts = t('value', {
    // A first question costs less than a cent, and "$0.00" would say it was free.
    used: usd(usedUsd, usedUsd < 0.01 ? 4 : 2),
    cap: usd(capUsd, 2),
  });
  return (
    <section
      aria-labelledby={id}
      className="mt-10 max-w-prose rounded-lg border border-hairline bg-card p-4"
    >
      <h2 id={id} className="text-xl font-semibold tracking-tight">
        {t('title', { month: monthName(month) })}
      </h2>
      <p className="mt-3 flex flex-wrap items-baseline justify-between gap-x-4">
        <span className="font-semibold">{amounts}</span>
        <span className="text-sm text-ink-secondary">{t('share', { share: percent(share) })}</span>
      </p>
      <div
        role="meter"
        aria-labelledby={id}
        aria-valuemin={0}
        aria-valuemax={1}
        aria-valuenow={share}
        aria-valuetext={amounts}
        className={`mt-2 h-3 overflow-hidden rounded-full forced-colors:border forced-colors:bg-card ${track}`}
      >
        <div
          className={`h-full rounded-e-full ${fill}`}
          style={{ width: `${share * 100}%`, minWidth: usedUsd > 0 ? 2 : 0 }}
        />
      </div>
      <p className="mt-3 flex items-start gap-2 text-sm">
        {state !== 'available' && <Warning serious={state === 'month_exhausted'} />}
        {t(state)}
      </p>
    </section>
  );
}

function Warning({ serious }: { serious: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      className={`mt-0.5 size-4 shrink-0 ${serious ? 'text-critical' : 'text-warning'}`}
    >
      <path d="M8 1.5 15 14H1Z" fill="currentColor" />
      <path d="M8 6v4M8 11.2v1.3" stroke="var(--surface-card)" strokeWidth="1.5" />
    </svg>
  );
}

/** Tall enough for two weeks of days. The rest scrolls. */
const TALLEST = 'max-h-96';

/** The last day isn't over, so its numbers aren't comparable with the others. */
function useDayName() {
  const t = useTranslations('Stats');
  return (day: string, isToday: boolean) => (isToday ? `${day} (${t('soFar')})` : day);
}

function AnswersByDay({ days }: { days: UsageDay[] }) {
  const t = useTranslations('Stats');
  const { count, shortDay } = useNumbers();
  const rowName = useDayName();
  const range = rangeOf(days);
  const most = Math.max(...days.map(answersOf));
  const [busiest, ...others] = days.filter((day) => answersOf(day) === most);
  const title = t('answers.title');
  return (
    <ChartFigure
      title={title}
      caption={
        busiest && others.length === 0
          ? t('answers.busiest', { day: shortDay(busiest.day, range), count: most })
          : t('answers.most', { count: most })
      }
      chart={<AnswerColumns days={days} />}
      table={
        <DataTable
          className={TALLEST}
          caption={title}
          columns={[
            t('columns.day'),
            t('columns.all'),
            t('sources.live'),
            t('sources.cache'),
            t('sources.recorded'),
          ]}
          rows={days.map((day, i) => ({
            key: day.day,
            cells: [
              rowName(shortDay(day.day, range), i === days.length - 1),
              count(answersOf(day)),
              count(day.live),
              count(day.cache),
              count(day.recorded),
            ],
          }))}
        />
      }
    />
  );
}

function LatencyByDay({
  days,
  latency,
}: {
  days: UsageDay[];
  latency: NonNullable<Usage['latency']>;
}) {
  const t = useTranslations('Stats');
  const { count, seconds, shortDay } = useNumbers();
  const rowName = useDayName();
  const range = rangeOf(days);
  const title = t('latency.title');
  return (
    <ChartFigure
      title={title}
      caption={t('latency.caption', {
        days: USAGE_DAYS,
        p50: seconds(latency.p50),
        p95: seconds(latency.p95),
      })}
      chart={<LatencyLines days={days} />}
      table={
        <DataTable
          className={TALLEST}
          caption={title}
          columns={[t('columns.day'), t('columns.answers'), t('latency.p50'), t('latency.p95')]}
          rows={days.map((each, i) => ({
            key: each.day,
            cells: [
              rowName(shortDay(each.day, range), i === days.length - 1),
              count(each.latency?.answers ?? 0),
              each.latency ? seconds(each.latency.p50) : '–',
              each.latency ? seconds(each.latency.p95) : '–',
            ],
          }))}
        />
      }
    />
  );
}

/** What came of every question and explanation, by its code. */
function Results({ results }: { results: Usage['results'] }) {
  // i18n-keys: Stats.results.query, Stats.results.clarify, Stats.results.unsupported
  // i18n-keys: Stats.results.verified, Stats.results.unverified, Stats.results.aborted
  // i18n-keys: Stats.results.ai_busy, Stats.results.ai_timeout, Stats.results.ai_refused
  // i18n-keys: Stats.results.invalid_output, Stats.results.ai_failed, Stats.results.budget_exhausted
  const t = useTranslations('Stats');
  const { count } = useNumbers();
  return (
    <Section title={t('outcomes.title')} wide>
      <p className="max-w-prose">{t('outcomes.body')}</p>
      <DataTable
        caption={t('outcomes.table')}
        columns={[t('columns.result'), t('columns.questions'), t('columns.explanations')]}
        rows={results.map(({ code, questions, explanations }) => ({
          key: code,
          cells: [
            // The code under its meaning, and not in a column of its own, so that a phone has room for both counts.
            <Fragment key={code}>
              {isLoggedResult(code) ? t(`results.${code}`) : t('outcomes.unknown')}{' '}
              <code className="block text-xs text-ink-secondary">{code}</code>
            </Fragment>,
            count(questions),
            count(explanations),
          ],
        }))}
      />
    </Section>
  );
}
