import type { routing } from '@/i18n/routing';

import type messages from '../../messages/en.json';

// English is the reference catalogue: a key missing from it is a type error, and
// scripts/i18n-check.ts keeps es.json in step and flags unused keys (plan 7.13).
declare module 'next-intl' {
  interface AppConfig {
    Locale: (typeof routing.locales)[number];
    Messages: typeof messages;
  }
}
