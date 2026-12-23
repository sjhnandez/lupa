import { useTranslations } from 'next-intl';

import { PageIntro } from '@/components/layout/page-intro';
import { REPOSITORY_URL } from '@/components/layout/repository';

import { bulletListClass, Section, stepListClass } from './section';

const keyClass =
  'rounded border border-control bg-card px-1.5 py-0.5 font-sans text-sm whitespace-nowrap';

/**
 * How it works, the data, who wrote what, privacy and the keyboard (plan 4.4, 7.11, 10.4).
 */
export function AboutContent() {
  const t = useTranslations('About');

  return (
    <>
      <PageIntro title={t('title')} intro={t('intro')} />

      <Section title={t('steps.title')}>
        <ol className={stepListClass}>
          <li>{t('steps.ask')}</li>
          <li>{t('steps.understand')}</li>
          <li>{t('steps.run')}</li>
          <li>{t('steps.explain')}</li>
        </ol>
        <p>{t('steps.without')}</p>
      </Section>

      <Section title={t('data.title')}>
        <p>{t('data.body')}</p>
        <p>
          <a href={`${REPOSITORY_URL}/blob/main/docs/data.md`}>{t('data.link')}</a>
        </p>
      </Section>

      <Section title={t('authors.title')}>
        <p>{t('authors.claude')}</p>
        <p>{t('authors.maintainer')}</p>
        <p>
          <a href={`${REPOSITORY_URL}/blob/main/docs/ai-log.md`}>{t('authors.link')}</a>
        </p>
      </Section>

      <Section title={t('privacy.title')}>
        <ul className={bulletListClass}>
          <li>{t('privacy.accounts')}</li>
          <li>{t('privacy.cookies')}</li>
          <li>{t('privacy.questions')}</li>
          <li>{t('privacy.ip')}</li>
          <li>{t('privacy.others')}</li>
          <li>{t('privacy.theme')}</li>
        </ul>
      </Section>

      <Section title={t('keyboard.title')}>
        <p>{t('keyboard.intro')}</p>
        <dl className="grid grid-cols-[auto_1fr] items-baseline gap-x-4 gap-y-2">
          <dt>
            <kbd className={keyClass}>Tab</kbd>
          </dt>
          <dd>{t('keyboard.tab')}</dd>
          <dt>
            <kbd className={keyClass}>Shift + Tab</kbd>
          </dt>
          <dd>{t('keyboard.shiftTab')}</dd>
          <dt>
            <kbd className={keyClass}>Enter</kbd>
          </dt>
          <dd>{t('keyboard.enter')}</dd>
          <dt>
            <kbd className={keyClass}>{t('keyboard.arrowKeys')}</kbd>
          </dt>
          <dd>{t('keyboard.arrows')}</dd>
          <dt>
            <kbd className={keyClass}>Ctrl + K</kbd>
          </dt>
          <dd>{t('keyboard.ctrlK')}</dd>
          <dt>
            <kbd className={keyClass}>Escape</kbd>
          </dt>
          <dd>{t('keyboard.escape')}</dd>
        </dl>
        <p>{t('keyboard.skip')}</p>
        <p>{t('keyboard.safari')}</p>
      </Section>
    </>
  );
}
