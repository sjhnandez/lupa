import '@testing-library/jest-dom/vitest';

import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

// jsdom has no matchMedia. This one answers "(prefers-color-scheme: dark)" from a flag that
// tests flip with window.__setSystemDark(true), firing "change" like a real system switch.
let systemDark = false;
const queries = new Set<FakeMediaQueryList>();

class FakeMediaQueryList extends EventTarget {
  readonly media: string;
  onchange: ((event: MediaQueryListEvent) => void) | null = null;

  constructor(media: string) {
    super();
    this.media = media;
  }

  get matches(): boolean {
    return this.media.includes('dark') ? systemDark : false;
  }
}

window.matchMedia = (query: string): MediaQueryList => {
  const list = new FakeMediaQueryList(query);
  queries.add(list);
  // The fake implements what the app uses (matches, media, change events), not the legacy
  // addListener/removeListener pair, so it can't be typed as a full MediaQueryList.
  return list as unknown as MediaQueryList;
};

// jsdom has no layout, so it has nothing to scroll either.
Element.prototype.scrollIntoView = () => undefined;

declare global {
  interface Window {
    __setSystemDark: (dark: boolean) => void;
  }
}

window.__setSystemDark = (dark: boolean) => {
  systemDark = dark;
  for (const list of queries) list.dispatchEvent(new Event('change'));
};

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  delete document.documentElement.dataset.theme;
  systemDark = false;
  queries.clear();
});
