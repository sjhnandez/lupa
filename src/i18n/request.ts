import { hasLocale } from 'next-intl';
import { getRequestConfig } from 'next-intl/server';
import { locale as rootLocale } from 'next/root-params';

import { routing } from './routing';

export default getRequestConfig(async ({ locale: explicit }) => {
  // An explicit locale (getTranslations({ locale })) wins; otherwise the [locale] segment does.
  // The segment also catches unknown paths, so anything that isn't a locale falls back.
  const requested = explicit ?? (await rootLocale());
  const locale = hasLocale(routing.locales, requested) ? requested : routing.defaultLocale;
  const messages = (await import(`../../messages/${locale}.json`)) as {
    default: typeof import('../../messages/en.json');
  };

  return {
    locale,
    // Dates are always formatted in the dataset's own time zone, passed explicitly (plan 7.13).
    // UTC is only the fallback for anything formatted without one.
    timeZone: 'UTC',
    messages: messages.default,
  };
});
