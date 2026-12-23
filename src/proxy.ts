import createMiddleware from 'next-intl/middleware';
import type { NextRequest, NextResponse } from 'next/server';

import { routing } from './i18n/routing';
import { pagePolicy } from './server/security-headers';

const routeLocale = createMiddleware(routing);

/**
 * Next.js 16 calls middleware "proxy". It routes locales and gives every page a Content Security Policy with
 * a nonce of its own (ADR 0011). Next.js reads the nonce from the policy on the request and puts it on the
 * scripts it writes; the layout reads `x-nonce` for ours. Both are set here, over whatever a visitor sent.
 */
export default function proxy(request: NextRequest): NextResponse {
  const nonce = Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString('base64');
  const policy = pagePolicy(nonce, { dev: process.env.NODE_ENV === 'development' });
  request.headers.set('x-nonce', nonce);
  request.headers.set('Content-Security-Policy', policy);

  const response = routeLocale(request);
  response.headers.set('Content-Security-Policy', policy);
  return response;
}

export const config = {
  matcher: [
    // Everything except the API, Next.js's and Vercel's own paths, and files, which have an extension.
    '/((?!api/|_next/|_vercel/|.*\\..*).*)',
    // Under a language there are no files, only pages: /en/x.y is a "not found" page like any other.
    '/(en|es)/:path*',
  ],
};
