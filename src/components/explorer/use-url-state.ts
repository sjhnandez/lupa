import { useSearchParams } from 'next/navigation';
import { startTransition, useOptimistic } from 'react';

import { encodeSpec } from '@/core/encode';
import type { QuerySpec } from '@/core/spec';

import { readUrl, type UrlState } from './url-state';

/**
 * The explorer's URL as state. Next.js follows `history.pushState`, so the page isn't asked for again.
 * Its hooks see the new URL a moment later, in a transition; until then the optimistic value stands in,
 * so a control never shows its old value for a frame.
 */
export function useUrlState(): [
  UrlState,
  (spec: QuerySpec | null, history: 'push' | 'replace') => void,
] {
  const current = useSearchParams().toString();
  const [query, setQuery] = useOptimistic(current);

  const setSpec = (spec: QuerySpec | null, history: 'push' | 'replace') => {
    const next = new URLSearchParams(query);
    if (spec === null) next.delete('s');
    else next.set('s', encodeSpec(spec));
    startTransition(() => {
      setQuery(next.toString());
      const url = next.size > 0 ? `?${next.toString()}` : window.location.pathname;
      if (history === 'push') window.history.pushState(null, '', url);
      else window.history.replaceState(null, '', url);
    });
  };
  return [readUrl(new URLSearchParams(query)), setSpec];
}
