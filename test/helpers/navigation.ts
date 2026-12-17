import { useMemo, useSyncExternalStore } from 'react';

/**
 * Stands in for `next/navigation` in component tests: like Next.js, `useSearchParams` follows
 * `history.pushState`, `replaceState` and Back. Use it as
 *
 *   vi.mock('next/navigation', () => import('../../../test/helpers/navigation'));
 */
const listeners = new Set<() => void>();

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  window.addEventListener('popstate', onChange);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener('popstate', onChange);
  };
}

export function useSearchParams(): URLSearchParams {
  const search = useSyncExternalStore(subscribe, () => window.location.search);
  return useMemo(() => new URLSearchParams(search), [search]);
}

export type HistoryStep = { history: 'push' | 'replace'; query: URLSearchParams };

/** Opens a URL and returns the list that every later step in the history is added to. */
export function openUrl(url: string): HistoryStep[] {
  window.history.replaceState(null, '', url);
  const steps: HistoryStep[] = [];
  for (const history of ['push', 'replace'] as const) {
    const method = `${history}State` as const;
    // The prototype's own, so that each test starts from an unpatched one.
    const native = History.prototype[method].bind(window.history);
    window.history[method] = (...args) => {
      native(...args);
      steps.push({ history, query: new URLSearchParams(window.location.search) });
      for (const notify of listeners) notify();
    };
  }
  return steps;
}
