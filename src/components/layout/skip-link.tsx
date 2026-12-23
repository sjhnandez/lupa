import { useTranslations } from 'next-intl';

/**
 * A link that shows when it has the focus. The first of every page skips to its content (plan 7.11, 10.2), and
 * the explorer has one past its filters.
 */
export function SkipLink({ to = 'main' }: { to?: 'main' | 'results' }) {
  // i18n-keys: SkipLink.main, SkipLink.results
  const t = useTranslations('SkipLink');
  return (
    <a
      href={`#${to}`}
      className="sr-only rounded-md bg-card px-4 py-2 font-medium text-ink focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50"
    >
      {t(to)}
    </a>
  );
}
