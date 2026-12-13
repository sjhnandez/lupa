import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';

import { PageIntro } from '@/components/layout/page-intro';
import { resolveLocale } from '@/i18n/locale';
import { pageMetadata } from '@/i18n/metadata';

export async function generateMetadata(): Promise<Metadata> {
  const locale = await resolveLocale();
  const t = await getTranslations({ locale, namespace: 'Evals' });
  return pageMetadata({ locale, path: '/evals', title: t('title') });
}

/** The /evals page (plan 9.4). M4 renders the latest eval report here. */
export default async function EvalsPage() {
  const locale = await resolveLocale();
  const t = await getTranslations({ locale, namespace: 'Evals' });
  return <PageIntro title={t('title')} intro={t('intro')} />;
}
