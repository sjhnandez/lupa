import { useTranslations } from 'next-intl';

import { Link } from '@/i18n/navigation';

import { LocaleSwitch } from './locale-switch';
import { Logo } from './logo';
import { NavLink } from './nav-link';
import { ThemeToggle } from './theme-toggle';

export const REPOSITORY_URL = 'https://github.com/sjhnandez/lupa';

const navLinkClass =
  'inline-flex min-h-10 items-center text-ink no-underline hover:underline aria-[current=page]:underline';

/** Header (plan 4.5). M2 adds the dataset switch. */
export function SiteHeader() {
  const t = useTranslations('Header');

  return (
    <header className="border-b border-hairline bg-card">
      {/* Visual order always matches tab order: logo, navigation, then the controls.
          M2 revisits the narrow layout when it adds the dataset switch (plan 4.5). */}
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-1 px-4 py-2">
        <Link
          href="/"
          className="inline-flex min-h-10 items-center gap-2 text-lg font-semibold text-ink no-underline"
        >
          <Logo className="size-7" />
          Lupa
        </Link>
        <nav aria-label={t('nav.label')}>
          <ul className="flex flex-wrap gap-x-4">
            <li>
              <NavLink href="/about" className={navLinkClass}>
                {t('nav.about')}
              </NavLink>
            </li>
            <li>
              <NavLink href="/evals" className={navLinkClass}>
                {t('nav.evals')}
              </NavLink>
            </li>
            <li>
              <NavLink href="/stats" className={navLinkClass}>
                {t('nav.stats')}
              </NavLink>
            </li>
            <li>
              <a href={REPOSITORY_URL} className={navLinkClass}>
                {t('nav.github')}
              </a>
            </li>
          </ul>
        </nav>
        <div className="ms-auto flex items-center gap-2">
          <LocaleSwitch />
          <ThemeToggle />
        </div>
      </div>
      <p className="border-t border-hairline px-4 py-1 text-center text-sm text-ink-secondary">
        {t('notice')}
      </p>
    </header>
  );
}
