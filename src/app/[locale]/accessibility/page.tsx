import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';

import { PageIntro } from '@/components/layout/page-intro';
import { resolveLocale } from '@/i18n/locale';
import { pageMetadata } from '@/i18n/metadata';

export async function generateMetadata(): Promise<Metadata> {
  const locale = await resolveLocale();
  const t = await getTranslations({ locale, namespace: 'Accessibility' });
  return pageMetadata({ locale, path: '/accessibility', title: t('title') });
}

/** The accessibility statement and known limitations (plan 10.2). M2 and M5 fill it in. */
export default async function AccessibilityPage() {
  const locale = await resolveLocale();
  const t = await getTranslations({ locale, namespace: 'Accessibility' });
  return <PageIntro title={t('title')} intro={t('intro')} />;
}
