import createMiddleware from 'next-intl/middleware';

import { routing } from './i18n/routing';

// Next.js 16 calls middleware "proxy". For now it only routes locales; M5 adds the CSP nonce here.
export default createMiddleware(routing);

export const config = {
  // Everything except API routes, Next.js internals, Vercel internals and files with an extension.
  matcher: '/((?!api|_next|_vercel|.*\\..*).*)',
};
