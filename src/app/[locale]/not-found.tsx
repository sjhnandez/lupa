import { useTranslations } from 'next-intl';

import { SiteLink } from '@/components/layout/site-link';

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
