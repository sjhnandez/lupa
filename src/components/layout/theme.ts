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

function storedTheme(): Theme | null {
  try {
    const value = window.localStorage.getItem(THEME_STORAGE_KEY);
    return value === 'light' || value === 'dark' ? value : null;
  } catch {
    return null;
  }
}

export function currentTheme(): Theme {
  return storedTheme() ?? systemTheme();
}

const listeners = new Set<() => void>();

export function setTheme(next: Theme): void {
  const root = document.documentElement;
  try {
    if (next === systemTheme()) {
      window.localStorage.removeItem(THEME_STORAGE_KEY);
      delete root.dataset.theme;
    } else {
      window.localStorage.setItem(THEME_STORAGE_KEY, next);
      root.dataset.theme = next;
    }
  } catch {
    // Storage can be unavailable (private mode, blocked); the choice then lasts for this page only.
    root.dataset.theme = next;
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
