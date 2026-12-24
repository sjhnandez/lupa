import type { Metadata } from 'next';
import { NextIntlClientProvider } from 'next-intl';
import { getTranslations } from 'next-intl/server';
import { Instrument_Sans } from 'next/font/google';
import { headers } from 'next/headers';
import { connection } from 'next/server';

import { SiteFooter } from '@/components/layout/site-footer';
import { SiteHeader } from '@/components/layout/site-header';
import { SkipLink } from '@/components/layout/skip-link';
import { themeInitScript } from '@/components/layout/theme';
import { resolveLocale } from '@/i18n/locale';
import { PICTURE_SIZE } from '@/i18n/metadata';

import '../globals.css';

const instrumentSans = Instrument_Sans({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-instrument-sans',
});

const SITE_URL = 'https://lupa.superseb.xyz';

export async function generateMetadata(): Promise<Metadata> {
  const locale = await resolveLocale();
  const t = await getTranslations({ locale, namespace: 'Metadata' });
  return {
    metadataBase: new URL(SITE_URL),
    title: { default: t('title'), template: '%s · Lupa' },
    description: t('description'),
    openGraph: {
      images: {
        url: `/${locale}/og.png`,
        ...PICTURE_SIZE,
        type: 'image/png',
        alt: `Lupa. ${t('image.headline')}. ${t('image.about')}.`,
      },
    },
  };
}

export default async function LocaleLayout({ children }: LayoutProps<'/[locale]'>) {
  // Render per request (ADR 0011): the header's links depend on the query, so they must be right in
  // the HTML, before any script runs.
  await connection();
  const locale = await resolveLocale();
  const nonce = (await headers()).get('x-nonce') ?? undefined;

  return (
    // The theme script sets data-theme before hydration, so React must not compare that attribute.
    <html lang={locale} className={instrumentSans.variable} suppressHydrationWarning>
      <head>
        {/* Browsers hide the nonce from scripts, so React would find it missing. */}
        <script
          nonce={nonce}
          suppressHydrationWarning
          dangerouslySetInnerHTML={{ __html: themeInitScript }}
        />
      </head>
      <body className="flex min-h-dvh flex-col bg-page font-sans text-ink antialiased">
        <NextIntlClientProvider>
          <SkipLink />
          <SiteHeader />
          <main
            id="main"
            tabIndex={-1}
            className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 focus:outline-none"
          >
            {children}
          </main>
          <SiteFooter version={process.env.NEXT_PUBLIC_APP_VERSION ?? '0.0.0'} />
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
