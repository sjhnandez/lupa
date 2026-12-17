import { useTranslations } from 'next-intl';

import { REPOSITORY_URL } from './site-header';
import { SiteLink } from './site-link';

/**
 * Footer (plan 4.5): the privacy note (10.4), the merchant disclaimer, version, repository, and the
 * accessibility statement, which nothing else links to.
 */
export function SiteFooter({ version }: { version: string }) {
  const t = useTranslations('Footer');

  return (
    <footer className="border-t border-hairline bg-card">
      <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-6 text-sm text-ink-secondary">
        <p>{t('privacy')}</p>
        <p>{t('merchants')}</p>
        <p className="-mt-1 flex flex-wrap gap-x-4">
          <a href={`${REPOSITORY_URL}/blob/main/CHANGELOG.md`} className="py-1 text-ink-secondary">
            {t('version', { version })}
          </a>
          <a href={REPOSITORY_URL} className="py-1 text-ink-secondary">
            {t('repository')}
          </a>
          <SiteLink href="/accessibility" className="py-1 text-ink-secondary">
            {t('accessibility')}
          </SiteLink>
        </p>
      </div>
    </footer>
  );
}
