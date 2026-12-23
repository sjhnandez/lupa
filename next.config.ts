import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';

import pkg from './package.json' with { type: 'json' };
import { API_POLICY, SECURITY_HEADERS } from './src/server/security-headers';

const withNextIntl = createNextIntlPlugin({
  requestConfig: './src/i18n/request.ts',
  experimental: {
    messages: { format: 'json', path: './messages', locales: ['en', 'es'], precompile: true },
  },
});

const nextConfig: NextConfig = {
  // Cache Components (and with them Partial Prerendering) stay off. Plan 10.4 needs a
  // per-request nonce CSP, and a prerendered static shell can't carry a nonce. See ADR 0011.
  cacheComponents: false,
  reactStrictMode: true,
  poweredByHeader: false,
  // The pages' Content Security Policy is in src/proxy.ts, since it has a nonce.
  headers: () =>
    Promise.resolve([
      { source: '/:path*', headers: SECURITY_HEADERS },
      {
        source: '/api/:path*',
        headers: [{ key: 'Content-Security-Policy', value: API_POLICY }],
      },
    ]),
  env: {
    NEXT_PUBLIC_APP_VERSION: pkg.version,
  },
  turbopack: {
    rules: {
      '*.css': {
        loaders: ['@tailwindcss/turbopack'],
        as: '*.css',
      },
    },
  },
};

export default withNextIntl(nextConfig);
