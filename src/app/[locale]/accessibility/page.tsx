import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';

import { AccessibilityContent } from '@/components/content/accessibility-content';
import { resolveLocale } from '@/i18n/locale';
import { pageMetadata } from '@/i18n/metadata';

export async function generateMetadata(): Promise<Metadata> {
  const locale = await resolveLocale();
  const t = await getTranslations({ locale, namespace: 'Accessibility' });
  return pageMetadata({ locale, path: '/accessibility', title: t('title') });
}

/** The accessibility statement and known limitations (plan 10.2). */
export default function AccessibilityPage() {
  return <AccessibilityContent />;
}
