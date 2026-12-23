'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';

import { Link, usePathname } from '@/i18n/navigation';
import { routing } from '@/i18n/routing';

import { languageHref } from './link-query';
import { switchLinkClass } from './switch-link';

/** Each language in its own words, for whoever can't read the other. */
const OWN_NAMES = { en: 'English', es: 'Español' } as const;

/** EN/ES links that keep the current page, dataset, query and question. */
export function LocaleSwitch() {
  const t = useTranslations('LocaleSwitch');
  const current = useLocale();
  const href = languageHref(usePathname(), useSearchParams(), current);

  return (
    <ul aria-label={t('label')} className="flex items-center gap-1">
      {routing.locales.map((locale) => (
        <li key={locale}>
          <Link
            href={href}
            locale={locale}
            hrefLang={locale}
            aria-current={locale === current ? 'true' : undefined}
            className={switchLinkClass}
          >
            {locale.toUpperCase()}
            <span lang={locale} className="sr-only">
              {' '}
              · {OWN_NAMES[locale]}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
