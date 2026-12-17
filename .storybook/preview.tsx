import type { Decorator, Preview } from '@storybook/nextjs-vite';
import { NextIntlClientProvider } from 'next-intl';

import en from '../messages/en.json';
import es from '../messages/es.json';

import '../src/app/globals.css';

const messages = { en, es } as const;

/** The test runs set it (vitest.config.ts), to check every story in both themes. */
const { VITE_STORIES_THEME: theme = 'light' } = (
  import.meta as unknown as { env: Record<string, string | undefined> }
).env;

/** Every story renders inside the real message catalogue and theme, like the app. */
const withIntlAndTheme: Decorator = (Story, context) => {
  const locale = context.globals.locale === 'es' ? 'es' : 'en';
  const theme = context.globals.theme === 'dark' ? 'dark' : 'light';
  document.documentElement.lang = locale;
  document.documentElement.dataset.theme = theme;
  return (
    <NextIntlClientProvider locale={locale} messages={messages[locale]} timeZone="UTC">
      <div className="bg-page font-sans text-ink">
        <Story />
      </div>
    </NextIntlClientProvider>
  );
};

const preview: Preview = {
  parameters: {
    nextjs: { appDirectory: true, navigation: { pathname: '/en' } },
    // Plan 10.2: zero axe violations. A violation fails the story's test, not just the panel.
    a11y: {
      test: 'error',
      options: {
        runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'],
      },
    },
  },
  globalTypes: {
    locale: {
      description: 'Interface language',
      toolbar: { icon: 'globe', items: ['en', 'es'], dynamicTitle: true },
    },
    theme: {
      description: 'Theme',
      toolbar: { icon: 'contrast', items: ['light', 'dark'], dynamicTitle: true },
    },
  },
  initialGlobals: { locale: 'en', theme },
  decorators: [withIntlAndTheme],
};

export default preview;
