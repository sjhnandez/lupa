'use client';

import { useTranslations } from 'next-intl';

/**
 * A link that shows when it has the focus. The first of every page skips to its content (plan 7.11, 10.2), and
 * the explorer has one past its filters.
 *
 * It moves the focus itself. Left to the browser, the link adds a step to the history that Next.js knows nothing
 * of, and Back to that step changes the address and not the view. It is still a link, for before the page's
 * scripts have loaded.
 */
export function SkipLink({ to = 'main' }: { to?: 'main' | 'results' }) {
  // i18n-keys: SkipLink.main, SkipLink.results
  const t = useTranslations('SkipLink');
  return (
    <a
      href={`#${to}`}
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return; // a new tab, say
        const target = document.getElementById(to);
        if (!target) return;
        event.preventDefault();
        target.scrollIntoView();
        target.focus({ preventScroll: true });
      }}
      className="sr-only rounded-md bg-card px-4 py-2 font-medium text-ink focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50"
    >
      {t(to)}
    </a>
  );
}
