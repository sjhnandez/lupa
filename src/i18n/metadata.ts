import type { Metadata } from 'next';

import { routing, type Locale } from './routing';

/** Of the picture that shared links show (src/app/[locale]/og.png/route.tsx), in pixels. */
export const PICTURE_SIZE = { width: 1200, height: 630 };

/**
 * Per-page metadata: the title (the explorer keeps the site title), the canonical URL and the
 * alternate-language links. `path` is the page's path without the locale, such as "/about".
 */
export function pageMetadata({
  locale,
  path,
  title,
}: {
  locale: Locale;
  path: string;
  title?: string;
}): Metadata {
  const languages: Record<string, string> = Object.fromEntries(
    routing.locales.map((l) => [l, `/${l}${path}`]),
  );
  languages['x-default'] = `/${routing.defaultLocale}${path}`;

  return {
    ...(title === undefined ? {} : { title }),
    alternates: { canonical: `/${locale}${path}`, languages },
  };
}
