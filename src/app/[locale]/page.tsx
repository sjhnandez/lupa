import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { redirect } from 'next/navigation';

import { Explorer } from '@/components/explorer/explorer';
import type { ExplorerProps } from '@/components/explorer/explorer-view';
import { AskExamples } from '@/components/ask/ask-examples';
import type { AnswerRequest } from '@/components/explorer/fetch-answer';
import { PageIntro } from '@/components/layout/page-intro';
import { SkipLink } from '@/components/layout/skip-link';
import { defaultSpec } from '@/core/default-spec';
import { CATALOGS } from '@/data/catalog';
import { examples } from '@/data/examples';
import { localDate } from '@/data/materialize';
import { sharedDb } from '@/db/client';
import { resolveLocale } from '@/i18n/locale';
import { pageMetadata } from '@/i18n/metadata';
import { aiStatus } from '@/server/ai-registry';
import { answerQuery } from '@/server/answer-query';
import { appClock } from '@/server/clock';
import { explorerCatalog } from '@/server/explorer-catalog';
import { readExplorerUrl } from '@/server/explorer-url';
import { reasonFor } from '@/db/reason';
import { within } from '@/server/within';

export async function generateMetadata(): Promise<Metadata> {
  const locale = await resolveLocale();
  return pageMetadata({ locale, path: '' });
}

export const maxDuration = 15;

/** Nothing shows until the first answer, so it can't take long. Neon wakes up in about a second. */
const FIRST_ANSWER_MS = 3000;

/** The first answer, through the same function as /api/query (plan 7.11). */
async function firstAnswer(request: AnswerRequest): Promise<ExplorerProps['initial']> {
  try {
    const answer = await within(answerQuery(sharedDb(), request, appClock()), FIRST_ANSWER_MS);
    return { request, answer, answeredAt: Date.now() };
  } catch (error) {
    // The page still opens: the browser asks again, and shows an error if that fails too.
    console.error(`The explorer's first answer failed: ${reasonFor(error)}`);
    return null;
  }
}

/** The explorer (plan 4.5). M2.3 and M2.4 add the controls and the views; M3 the ask experience. */
export default async function ExplorerPage({ searchParams }: PageProps<'/[locale]'>) {
  const locale = await resolveLocale();
  const url = readExplorerUrl(await searchParams, locale);
  if (url.corrected !== null) {
    redirect(`/${locale}${url.corrected === '' ? '' : `?${url.corrected}`}`);
  }

  const { datasetId } = url;
  const today = localDate(CATALOGS[datasetId].dataset.timeZone, appClock()());
  const opening = defaultSpec(today);
  const spec = url.spec ?? opening;
  const page = spec.view.kind === 'list' ? url.page : 0;
  const initial = await firstAnswer({ datasetId, spec, locale, page });

  const ai = aiStatus();
  const enabled = ai.enabled && ai.configured;
  const questions = examples(datasetId, locale, today).map(({ question }) => question);
  const t = await getTranslations({ locale, namespace: 'Explorer' });
  return (
    <>
      <PageIntro title={t('title')} intro={t('intro')} />
      <SkipLink to="results" />
      <Explorer
        defaultSpec={opening}
        initial={initial}
        today={today}
        catalog={explorerCatalog(datasetId, locale)}
        ask={{ enabled, examples: questions }}
        askBelow={
          <AskExamples examples={questions} enabled={enabled} demo={ai.implementation === 'fake'} />
        }
      />
    </>
  );
}
