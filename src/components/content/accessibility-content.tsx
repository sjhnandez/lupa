import { useFormatter, useTranslations } from 'next-intl';

import { PageIntro } from '@/components/layout/page-intro';
import { REPOSITORY_URL } from '@/components/layout/repository';

import { bulletListClass, Section } from './section';

/** Change it whenever the statement is checked against the app. */
const REVIEWED = new Date('2026-12-22T12:00:00Z');

/** The accessibility statement and its known limitations (plan 4.4, 10.2). */
export function AccessibilityContent() {
  const t = useTranslations('Accessibility');
  const format = useFormatter();

  return (
    <>
      <PageIntro title={t('title')} intro={t('intro')} />

      <Section title={t('features.title')}>
        <ul className={bulletListClass}>
          <li>{t('features.keyboard')}</li>
          <li>{t('features.contrast')}</li>
          <li>{t('features.zoom')}</li>
          <li>{t('features.charts')}</li>
          <li>{t('features.forcedColors')}</li>
          <li>{t('features.motion')}</li>
          <li>{t('features.language')}</li>
        </ul>
      </Section>

      <Section title={t('testing.title')}>
        <p>{t('testing.automatic')}</p>
        <p>{t('testing.limits')}</p>
      </Section>

      <Section title={t('limitations.title')}>
        <ul className={bulletListClass}>
          <li>{t('limitations.screenReader')}</li>
          <li>{t('limitations.dimmed')}</li>
          <li>{t('limitations.longCharts')}</li>
          <li>{t('limitations.audit')}</li>
        </ul>
      </Section>

      <Section title={t('contact.title')}>
        <p>
          {t.rich('contact.body', {
            link: (chunks) => <a href={`${REPOSITORY_URL}/issues`}>{chunks}</a>,
          })}
        </p>
        <p className="text-ink-secondary">
          {t('reviewed', {
            date: format.dateTime(REVIEWED, { dateStyle: 'long', timeZone: 'UTC' }),
          })}
        </p>
      </Section>
    </>
  );
}
