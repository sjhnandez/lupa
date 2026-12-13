import { defineRouting } from 'next-intl/routing';

export const routing = defineRouting({
  locales: ['en', 'es'],
  defaultLocale: 'en',
  localePrefix: 'always',
  // Plan 10.4 allows no cookies apart from Turnstile's, so the locale lives only in the URL.
  // Visiting "/" still negotiates the locale from Accept-Language.
  localeCookie: false,
});

export type Locale = (typeof routing.locales)[number];
