import type { Locale } from '@/i18n/routing';

/**
 * Cloudflare Turnstile in the browser (plan 7.8, ADR 0008). Its script loads with the first live question,
 * never with the page.
 * https://developers.cloudflare.com/turnstile/get-started/client-side-rendering/
 */
const SCRIPT_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

/** Cloudflare's public test key that always passes. src/server/turnstile.ts has the secret that goes with it. */
const TEST_SITE_KEY = '1x00000000000000000000AA';

/** How long the script may take. A blocker can leave the request hanging. */
export const SCRIPT_TIMEOUT_MS = 10_000;

/** The options of `turnstile.render` that Lupa uses. */
export type WidgetOptions = {
  sitekey: string;
  appearance: 'interaction-only';
  language: Locale;
  theme: 'auto' | 'light' | 'dark';
  size: 'flexible';
  retry: 'never';
  'refresh-expired': 'never';
  'response-field': false;
  callback: (token: string) => void;
  'before-interactive-callback': () => void;
  'after-interactive-callback': () => void;
  'error-callback': () => void;
  'unsupported-callback': () => void;
};

export type Turnstile = {
  render: (container: HTMLElement, options: WidgetOptions) => string | undefined;
  remove: (widgetId: string) => void;
};

declare global {
  interface Window {
    turnstile?: Turnstile;
  }
}

let loading: Promise<Turnstile | null> | undefined;

/** Loads the script once. Null when it can't be loaded, and then the next question tries again. */
function loadTurnstile(): Promise<Turnstile | null> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  loading ??= new Promise<Turnstile | null>((resolve) => {
    const script = document.createElement('script');
    const finish = () => {
      clearTimeout(timer);
      if (!window.turnstile) {
        script.remove();
        loading = undefined;
      }
      resolve(window.turnstile ?? null);
    };
    const timer = setTimeout(finish, SCRIPT_TIMEOUT_MS);
    script.src = SCRIPT_URL;
    script.async = true;
    script.onload = finish;
    script.onerror = finish;
    document.head.append(script);
  });
  return loading;
}

/**
 * A token for one request, since each can be checked only once. Nothing shows in `container` unless
 * Cloudflare wants the visitor to do something. There is no hurry then. `onInteractive` hears when that
 * starts and ends, since a box that appears is easy to miss. The box goes away with its answer, so a focus
 * that went into it goes back to where it was.
 *
 * Undefined when there is no token to be had. The question is still worth sending: the examples and the
 * stored answers don't need one, and the server has the last word on the rest. Rejects only when `signal`
 * fires.
 */
export async function botToken(
  container: HTMLElement,
  {
    locale,
    signal,
    onInteractive,
  }: { locale: Locale; signal: AbortSignal; onInteractive: (isWaiting: boolean) => void },
): Promise<string | undefined> {
  const turnstile = await loadTurnstile();
  signal.throwIfAborted();
  if (!turnstile) return undefined;

  const { theme } = document.documentElement.dataset;
  const before = document.activeElement;
  let isWaiting = false;
  const wait = (now: boolean) => {
    if (now === isWaiting) return;
    isWaiting = now;
    onInteractive(now);
  };
  let widget: string | undefined;
  let onAbort: () => void = () => undefined;
  try {
    return await new Promise<string | undefined>((resolve, reject) => {
      onAbort = () => {
        reject(signal.reason as Error);
      };
      signal.addEventListener('abort', onAbort, { once: true });
      const giveUp = () => {
        resolve(undefined);
      };
      try {
        widget = turnstile.render(container, {
          sitekey: process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || TEST_SITE_KEY,
          appearance: 'interaction-only',
          language: locale,
          theme: theme === 'light' || theme === 'dark' ? theme : 'auto',
          size: 'flexible',
          retry: 'never',
          'refresh-expired': 'never',
          'response-field': false,
          callback: resolve,
          'before-interactive-callback': () => {
            wait(true);
          },
          'after-interactive-callback': () => {
            wait(false);
          },
          'error-callback': giveUp,
          'unsupported-callback': giveUp,
        });
      } catch {
        // Cloudflare throws on a bad key or option. The server has the last word on the question.
        giveUp();
      }
    });
  } finally {
    signal.removeEventListener('abort', onAbort);
    const hadFocus = container.contains(document.activeElement);
    if (widget !== undefined) turnstile.remove(widget);
    if (hadFocus && before instanceof HTMLElement) before.focus();
    wait(false); // it can also fail while it waits
  }
}
