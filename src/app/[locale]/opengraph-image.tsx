import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { ImageResponse } from 'next/og';
import { hasLocale } from 'next-intl';
import { getTranslations } from 'next-intl/server';

import { Logo } from '@/components/layout/logo';
import { routing } from '@/i18n/routing';

/**
 * The picture that a link to Lupa shows where it is shared, in the language of the page (plan 7.14). It is drawn
 * without a browser: only flexbox, no style sheet, and fonts read from files.
 */

const size = { width: 1200, height: 630 };
const contentType = 'image/png';

/** The light theme's tokens (src/styles/tokens.css). */
const COLORS = {
  page: '#f9f9f9',
  card: '#ffffff',
  ink: '#191919',
  secondary: '#666666',
  accent: '#257de0',
};

type Params = Promise<{ locale: string }>;

async function texts(params: Params) {
  const { locale: asked } = await params;
  const locale = hasLocale(routing.locales, asked) ? asked : routing.defaultLocale;
  const t = await getTranslations({ locale, namespace: 'Metadata.image' });
  return { headline: t('headline'), about: t('about'), question: t('question') };
}

export async function generateImageMetadata({ params }: { params: Params }) {
  const { headline, about } = await texts(params);
  return [{ id: 'card', alt: `Lupa. ${headline}. ${about}.`, size, contentType }];
}

const font = (weight: string) =>
  readFile(join(process.cwd(), 'assets', 'fonts', `InstrumentSans-${weight}.ttf`));

export default async function Image({ params }: { params: Params }) {
  const { headline, about, question } = await texts(params);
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
        <div style={{ fontSize: 88, fontWeight: 600, letterSpacing: '-0.02em' }}>{headline}</div>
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
          {question}
        </div>
      </div>
      <div style={{ fontSize: 30, color: COLORS.secondary }}>{about}</div>
    </div>,
    {
      ...size,
      fonts: [
        { name, data: medium, weight: 500 },
        { name, data: semiBold, weight: 600 },
      ],
    },
  );
}
