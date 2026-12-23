/**
 * The security headers (plan 10.4, ADR 0011, docs/threat-model.md). next.config.ts sends the fixed ones
 * with every response; src/proxy.ts gives each page a policy with a nonce of its own. No imports: Next.js
 * reads this file before the app is built.
 */

type Header = { key: string; value: string };

/** Cloudflare Turnstile: a script that opens a frame, both from here (src/components/ask/turnstile.ts). */
const TURNSTILE = 'https://challenges.cloudflare.com';

const policy = (directives: Record<string, readonly string[]>) =>
  Object.entries(directives)
    .map(([name, sources]) => [name, ...sources].join(' '))
    .join('; ');

/**
 * What a page may load and run. Only scripts with this response's nonce run, and what those load themselves
 * ('strict-dynamic'), which is how Next.js loads its files and how Turnstile gets in. Browsers that know
 * 'strict-dynamic' ignore the hosts beside it, and older ones go by them.
 */
export function pagePolicy(nonce: string, { dev = false } = {}): string {
  return policy({
    'default-src': ["'self'"],
    'script-src': [
      "'self'",
      `'nonce-${nonce}'`,
      "'strict-dynamic'",
      TURNSTILE,
      // React rebuilds the server's stack traces with eval, in development only.
      ...(dev ? ["'unsafe-eval'"] : []),
    ],
    // The dev server's overlay writes <style> elements. The build's styles are all files.
    'style-src': ["'self'", ...(dev ? ["'unsafe-inline'"] : [])],
    // The sizes and places of the charts' marks are style attributes in the server's HTML.
    'style-src-attr': ["'unsafe-inline'"],
    'img-src': ["'self'", 'data:'],
    'font-src': ["'self'"],
    'connect-src': ["'self'"],
    'frame-src': [TURNSTILE],
    'object-src': ["'none'"],
    'base-uri': ["'none'"],
    'form-action': ["'self'"],
    'frame-ancestors': ["'none'"],
  });
}

/** For what is no page and should never act as one: the API's JSON. */
export const API_POLICY = policy({ 'default-src': ["'none'"], 'frame-ancestors': ["'none'"] });

/** With every response. */
export const SECURITY_HEADERS: Header[] = [
  // Two years, as browsers' preload lists ask. Browsers ignore it over http, so localhost keeps working.
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  // The address of a page says what was asked of the data, so other sites get the host alone. Turnstile
  // needs that much, to check that the widget is on a site of ours.
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  {
    key: 'Permissions-Policy',
    // Only names that browsers know: Chromium warns about any other in the visitor's console.
    value: ['camera', 'microphone', 'geolocation', 'payment', 'usb']
      .map((feature) => `${feature}=()`)
      .join(', '),
  },
  // frame-ancestors, for browsers that don't know it.
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
];
