'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';

import { Link, usePathname } from '@/i18n/navigation';
import { routing } from '@/i18n/routing';

/**
 * EN/ES links that keep the current page and its query (dataset, spec, question).
 * Reading the query needs a Suspense boundary, so the server renders the same links without it.
 */
export function LocaleSwitch() {
  return (
    <Suspense fallback={<LocaleLinks query="" />}>
      <LocaleLinksWithQuery />
    </Suspense>
  );
}

function LocaleLinksWithQuery() {
  return <LocaleLinks query={useSearchParams().toString()} />;
}

function LocaleLinks({ query }: { query: string }) {
  // i18n-keys: LocaleSwitch.en, LocaleSwitch.es
  const t = useTranslations('LocaleSwitch');
  const current = useLocale();
  const pathname = usePathname();
  const href = query ? `${pathname}?${query}` : pathname;

  return (
    <ul aria-label={t('label')} className="flex items-center gap-1">
      {routing.locales.map((locale) => (
        <li key={locale}>
          <Link
            href={href}
            locale={locale}
            hrefLang={locale}
            aria-current={locale === current ? 'true' : undefined}
            className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-md px-2 text-sm font-medium text-ink no-underline aria-[current=true]:bg-page aria-[current=true]:underline"
          >
            {locale.toUpperCase()}
            <span className="sr-only"> · {t(locale)}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
