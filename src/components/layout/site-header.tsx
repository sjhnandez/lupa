import { useTranslations } from 'next-intl';

import { DatasetSwitch } from './dataset-switch';
import { LocaleSwitch } from './locale-switch';
import { Logo } from './logo';
import { NavLink, SiteLink } from './site-link';
import { ThemeToggle } from './theme-toggle';

export const REPOSITORY_URL = 'https://github.com/sjhnandez/lupa';

const navLinkClass =
  'inline-flex min-h-10 items-center text-sm text-ink no-underline hover:underline aria-[current=page]:underline sm:text-base';

/**
 * Header (plan 4.5). The same order works at every width, so what you see always matches the tab
 * order: the logo, language and theme, then the dataset, then the links. On a phone each group
 * takes a row; from 1024 px all of them share one.
 */
export function SiteHeader() {
  const t = useTranslations('Header');

  return (
    <header className="border-b border-hairline bg-card">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2 lg:flex-nowrap">
        <SiteLink
          href="/"
          className="inline-flex min-h-10 items-center gap-2 text-lg font-semibold text-ink no-underline"
        >
          <Logo className="size-7" />
          Lupa
        </SiteLink>
        <div className="ms-auto flex items-center gap-2 sm:ms-0">
          <LocaleSwitch />
          <ThemeToggle />
        </div>
        <div className="basis-full sm:basis-auto">
          <DatasetSwitch />
        </div>
        <nav aria-label={t('nav.label')} className="basis-full lg:ms-auto lg:basis-auto">
          <ul className="flex flex-wrap gap-x-3 sm:gap-x-4">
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
      </div>
      <p className="border-t border-hairline px-4 py-1 text-center text-sm text-ink-secondary">
        {t('notice')}
      </p>
    </header>
  );
}
