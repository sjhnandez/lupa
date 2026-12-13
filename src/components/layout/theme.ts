/**
 * Theme state: the page follows the system unless the visitor picks the other theme.
 * An explicit choice lives in localStorage (no cookie, plan 10.4) and in <html data-theme>,
 * which tokens.css reads. Picking the theme the system already shows clears the choice,
 * so the page goes back to following the system.
 */

export type Theme = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'lupa-theme';

const DARK_QUERY = '(prefers-color-scheme: dark)';

/** Runs before first paint (inlined in <head>) so a stored choice never flashes the other theme. */
export const themeInitScript = `(function(){try{var t=localStorage.getItem('${THEME_STORAGE_KEY}');if(t==='light'||t==='dark'){document.documentElement.dataset.theme=t}}catch(e){}})();`;

export function systemTheme(): Theme {
  return window.matchMedia(DARK_QUERY).matches ? 'dark' : 'light';
}

/**
 * The theme the page shows. <html data-theme> is the source of truth: the init script copies a
 * stored choice into it before first paint, and setTheme keeps it current even when storage is
 * unavailable. Without the attribute, the page follows the system.
 */
export function currentTheme(): Theme {
  const explicit = document.documentElement.dataset.theme;
  return explicit === 'light' || explicit === 'dark' ? explicit : systemTheme();
}

const listeners = new Set<() => void>();

export function setTheme(next: Theme): void {
  const root = document.documentElement;
  const followSystem = next === systemTheme();

  if (followSystem) delete root.dataset.theme;
  else root.dataset.theme = next;

  try {
    if (followSystem) window.localStorage.removeItem(THEME_STORAGE_KEY);
    else window.localStorage.setItem(THEME_STORAGE_KEY, next);
  } catch {
    // Storage can be unavailable (private mode, blocked); the choice then lasts for this page only.
  }

  for (const listener of listeners) listener();
}

/** For useSyncExternalStore: notifies on explicit changes and on system theme changes. */
export function subscribeToTheme(onChange: () => void): () => void {
  listeners.add(onChange);
  const media = window.matchMedia(DARK_QUERY);
  media.addEventListener('change', onChange);
  return () => {
    listeners.delete(onChange);
    media.removeEventListener('change', onChange);
  };
}
