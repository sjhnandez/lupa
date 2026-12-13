import { useTranslations } from 'next-intl';

/** The first focusable element on every page (plan 7.11, 10.2). */
export function SkipLink() {
  const t = useTranslations('SkipLink');
  return (
    <a
      href="#main"
      className="sr-only rounded-md bg-card px-4 py-2 font-medium text-ink focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50"
    >
      {t('label')}
    </a>
  );
}
