import { useState } from 'react';

type Panels = typeof import('./filter-panels');

let loaded: Panels | null = null;

/**
 * The filters' panels, loaded when someone first reaches for one: the page's JavaScript budget has no
 * room for them (ADR 0006). `failed` is what an old tab gets after a new deployment, whose files have
 * other names.
 */
export function usePanels() {
  const [state, setState] = useState<Panels | 'failed' | null>(loaded);
  const load = () => {
    if (state !== null && state !== 'failed') return;
    import('./filter-panels').then(
      (panels) => {
        loaded = panels;
        setState(panels);
      },
      () => {
        setState('failed');
      },
    );
  };
  return { panels: state, load };
}
