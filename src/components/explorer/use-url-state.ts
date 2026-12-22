import { useSearchParams } from 'next/navigation';
import { startTransition, useOptimistic } from 'react';

import { encodeSpec } from '@/core/encode';
import type { QuerySpec } from '@/core/spec';

import { readUrl, type UrlState } from './url-state';

export type UrlChange = {
  /** The query, or null for the default view. Left out, it stays. */
  s?: QuerySpec | null;
  /** The question behind the query. Left out, it stays. */
  q?: string;
  /** The page of a list, from 0. Left out, it goes back to the first. */
  page?: number;
};

/**
 * The explorer's URL as state. Next.js follows `history.pushState`, so the page isn't asked for again.
 * Its hooks see the new URL a moment later, in a transition; until then the optimistic value stands in,
 * so a control never shows its old value for a frame.
 */
export function useUrlState(): [
  UrlState,
  (change: UrlChange, history: 'push' | 'replace') => void,
] {
  const current = useSearchParams().toString();
  const [query, setQuery] = useOptimistic(current);

  const change = ({ s, q, page = 0 }: UrlChange, history: 'push' | 'replace') => {
    const next = new URLSearchParams(query);
    if (s === null) next.delete('s');
    else if (s !== undefined) next.set('s', encodeSpec(s));
    if (q !== undefined) next.set('q', q);
    if (page === 0) next.delete('page');
    else next.set('page', String(page + 1));
    startTransition(() => {
      setQuery(next.toString());
      const url = next.size > 0 ? `?${next.toString()}` : window.location.pathname;
      if (history === 'push') window.history.pushState(null, '', url);
      else window.history.replaceState(null, '', url);
    });
  };
  return [readUrl(new URLSearchParams(query)), change];
}
