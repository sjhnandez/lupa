import { defineRouting } from 'next-intl/routing';

export const routing = defineRouting({
  locales: ['en', 'es'],
  defaultLocale: 'en',
  localePrefix: 'always',
  // Plan 10.4 allows no cookies apart from Turnstile's, so the locale lives only in the URL.
  // Visiting "/" still negotiates the locale from Accept-Language.
  localeCookie: false,
  // The page's head has the links to its other language (metadata.ts), with the site's own address. This
  // would send them again as a header, with the address of whatever host was asked.
  alternateLinks: false,
});

export type Locale = (typeof routing.locales)[number];
