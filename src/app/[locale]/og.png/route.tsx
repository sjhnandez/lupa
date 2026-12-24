import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { notFound } from 'next/navigation';
import { ImageResponse } from 'next/og';
import { hasLocale } from 'next-intl';
import { getTranslations } from 'next-intl/server';

import { Logo } from '@/components/layout/logo';
import { PICTURE_SIZE } from '@/i18n/metadata';
import { routing } from '@/i18n/routing';

/**
 * The picture that a link to Lupa shows where it is shared, in the language of the page (plan 7.14). It is drawn
 * without a browser: only flexbox, no style sheet, and fonts read from files.
 *
 * Both are drawn by the build, and no other language gets one. Next.js's own `opengraph-image` file would draw
 * and store another for every made-up language that someone asks for, if its description is to be translated.
 */
export const dynamicParams = false;
export const generateStaticParams = () => routing.locales.map((locale) => ({ locale }));

/** The light theme's tokens (src/styles/tokens.css). */
const COLORS = {
  page: '#f9f9f9',
  card: '#ffffff',
  ink: '#191919',
  secondary: '#666666',
  accent: '#257de0',
};

const font = (weight: string) =>
  readFile(join(process.cwd(), 'assets', 'fonts', `InstrumentSans-${weight}.ttf`));

export async function GET(_: Request, { params }: RouteContext<'/[locale]/og.png'>) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  const t = await getTranslations({ locale, namespace: 'Metadata.image' });
  const [medium, semiBold] = await Promise.all([font('Medium'), font('SemiBold')]);
  const name = 'Instrument Sans';
  return new ImageResponse(
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        padding: '72px 80px',
        background: COLORS.page,
        color: COLORS.ink,
        fontFamily: name,
        fontWeight: 500,
      }}
    >
      <div
        style={{ display: 'flex', alignItems: 'center', gap: 20, fontSize: 52, fontWeight: 600 }}
      >
        <Logo width={68} height={68} color={COLORS.ink} bars={COLORS.accent} />
        Lupa
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 40 }}>
        <div style={{ fontSize: 88, fontWeight: 600, letterSpacing: '-0.02em' }}>
          {t('headline')}
        </div>
        <div
          style={{
            display: 'flex',
            padding: '26px 32px',
            borderRadius: 16,
            border: `3px solid ${COLORS.accent}`,
            background: COLORS.card,
            fontSize: 38,
          }}
        >
          {t('question')}
        </div>
      </div>
      <div style={{ fontSize: 30, color: COLORS.secondary }}>{t('about')}</div>
    </div>,
    {
      ...PICTURE_SIZE,
      fonts: [
        { name, data: medium, weight: 500 },
        { name, data: semiBold, weight: 600 },
      ],
    },
  );
}
