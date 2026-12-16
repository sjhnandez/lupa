'use client';

import { useLocale, useTranslations } from 'next-intl';

import { Link, usePathname } from '@/i18n/navigation';
import { routing } from '@/i18n/routing';

import { languageHref } from './link-query';
import { switchLinkClass } from './switch-link';
import { WithQuery } from './with-query';

/** EN/ES links that keep the current page, dataset, query and question. */
export function LocaleSwitch() {
  // i18n-keys: LocaleSwitch.en, LocaleSwitch.es
  const t = useTranslations('LocaleSwitch');
  const current = useLocale();
  const pathname = usePathname();

  return (
    <WithQuery>
      {(query) => (
        <ul aria-label={t('label')} className="flex items-center gap-1">
          {routing.locales.map((locale) => (
            <li key={locale}>
              <Link
                href={languageHref(pathname, query, current)}
                locale={locale}
                hrefLang={locale}
                aria-current={locale === current ? 'true' : undefined}
                className={switchLinkClass}
              >
                {locale.toUpperCase()}
                <span className="sr-only"> · {t(locale)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </WithQuery>
  );
}
