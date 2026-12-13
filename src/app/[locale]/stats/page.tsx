import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';

import { PageIntro } from '@/components/layout/page-intro';
import { resolveLocale } from '@/i18n/locale';
import { pageMetadata } from '@/i18n/metadata';

export async function generateMetadata(): Promise<Metadata> {
  const locale = await resolveLocale();
  const t = await getTranslations({ locale, namespace: 'Stats' });
  return pageMetadata({ locale, path: '/stats', title: t('title') });
}

/** The /stats page (plan 10.5). M5 builds it. */
export default async function StatsPage() {
  const locale = await resolveLocale();
  const t = await getTranslations({ locale, namespace: 'Stats' });
  return <PageIntro title={t('title')} intro={t('intro')} />;
}
