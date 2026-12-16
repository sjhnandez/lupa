import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';

import { AboutContent } from '@/components/content/about-content';
import { resolveLocale } from '@/i18n/locale';
import { pageMetadata } from '@/i18n/metadata';

export async function generateMetadata(): Promise<Metadata> {
  const locale = await resolveLocale();
  const t = await getTranslations({ locale, namespace: 'About' });
  return pageMetadata({ locale, path: '/about', title: t('title') });
}

/** How it works, who wrote what, privacy and keyboard shortcuts (plan 4.4). */
export default function AboutPage() {
  return <AboutContent />;
}
