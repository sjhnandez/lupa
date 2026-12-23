import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';

import { resolveLocale } from '@/i18n/locale';

/** Here and not in not-found.tsx, since Next.js reads that file's metadata only at the root of the app. */
export async function generateMetadata(): Promise<Metadata> {
  const locale = await resolveLocale();
  const t = await getTranslations({ locale, namespace: 'NotFound' });
  return { title: t('title') };
}

/** Any unknown path under a locale renders the localized not-found page. */
export default function UnknownPage(): never {
  notFound();
}
