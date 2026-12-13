'use client';

import { useTranslations } from 'next-intl';
import { useSyncExternalStore } from 'react';

import { currentTheme, setTheme, subscribeToTheme, type Theme } from './theme';

function serverTheme(): Theme | null {
  return null;
}

export function ThemeToggle() {
  const t = useTranslations('Theme');
  // null until hydrated: the server can't know the visitor's theme.
  const theme = useSyncExternalStore(subscribeToTheme, currentTheme, serverTheme);
  const next: Theme = theme === 'dark' ? 'light' : 'dark';
  const label = next === 'dark' ? t('toDark') : t('toLight');

  return (
    <button
      type="button"
      onClick={() => {
        setTheme(next);
      }}
      aria-label={label}
      title={label}
      className="inline-flex size-10 items-center justify-center rounded-md border border-control text-ink hover:bg-page"
    >
      {next === 'dark' ? <MoonIcon /> : <SunIcon />}
    </button>
  );
}

function MoonIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="none">
      <path
        d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function SunIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="none">
      <circle cx="12" cy="12" r="4" stroke="currentColor" strokeWidth="2" />
      <path
        d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}
