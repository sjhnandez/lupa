import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';

import { StatsContent } from '@/components/stats/stats-content';
import { reasonFor } from '@/db/reason';
import { resolveLocale } from '@/i18n/locale';
import { pageMetadata } from '@/i18n/metadata';
import { recentUsage } from '@/server/usage';
import type { Usage } from '@/server/usage-types';

export async function generateMetadata(): Promise<Metadata> {
  const locale = await resolveLocale();
  const t = await getTranslations({ locale, namespace: 'Stats' });
  return pageMetadata({ locale, path: '/stats', title: t('title') });
}

export const maxDuration = 15;

/** Nothing shows until the numbers are in, or until `recentUsage` has waited long enough for them. */
async function readUsage(): Promise<Usage | null> {
  try {
    return (await recentUsage()).value;
  } catch (error) {
    console.error(`The usage couldn't be read: ${reasonFor(error)}`);
    return null;
  }
}

/** Usage and cost (plan 10.5). */
export default async function StatsPage() {
  return <StatsContent usage={await readUsage()} />;
}
