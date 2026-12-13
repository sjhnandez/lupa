import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';

import { PageIntro } from '@/components/layout/page-intro';
import { resolveLocale } from '@/i18n/locale';
import { pageMetadata } from '@/i18n/metadata';

export async function generateMetadata(): Promise<Metadata> {
  const locale = await resolveLocale();
  return pageMetadata({ locale, path: '' });
}

/** The explorer (plan 4.5). M2 builds it; M3 adds the ask experience. */
export default async function ExplorerPage() {
  const locale = await resolveLocale();
  const t = await getTranslations({ locale, namespace: 'Explorer' });
  return <PageIntro title={t('title')} intro={t('intro')} />;
}
