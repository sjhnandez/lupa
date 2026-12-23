import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';

import { EvalsContent } from '@/components/evals/evals-content';
import { resolveLocale } from '@/i18n/locale';
import { pageMetadata } from '@/i18n/metadata';
import { latestReport } from '@/server/latest-report';

export async function generateMetadata(): Promise<Metadata> {
  const locale = await resolveLocale();
  const t = await getTranslations({ locale, namespace: 'Evals' });
  return pageMetadata({ locale, path: '/evals', title: t('title') });
}

/** The last eval report (plan 9.4). */
export default function EvalsPage() {
  return <EvalsContent report={latestReport()} />;
}
