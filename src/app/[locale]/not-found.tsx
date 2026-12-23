import type { Metadata } from 'next';
import { useTranslations } from 'next-intl';
import { getTranslations } from 'next-intl/server';

import { SiteLink } from '@/components/layout/site-link';
import { resolveLocale } from '@/i18n/locale';

export async function generateMetadata(): Promise<Metadata> {
  const locale = await resolveLocale();
  const t = await getTranslations({ locale, namespace: 'NotFound' });
  return { title: t('title') };
}

export default function NotFound() {
  const t = useTranslations('NotFound');
  return (
    <div className="max-w-prose">
      <h1 className="text-3xl font-semibold tracking-tight">{t('title')}</h1>
      <p className="mt-3 text-lg text-ink-secondary">{t('body')}</p>
      <p className="mt-6">
        <SiteLink href="/">{t('home')}</SiteLink>
      </p>
    </div>
  );
}
