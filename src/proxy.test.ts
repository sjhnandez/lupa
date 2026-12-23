import { NextRequest } from 'next/server';
import { unstable_doesMiddlewareMatch as doesProxyMatch } from 'next/experimental/testing/server';
import { describe, expect, it } from 'vitest';

import { routing } from './i18n/routing';
import proxy, { config } from './proxy';

const visit = (path: string, headers: Record<string, string> = {}) =>
  proxy(new NextRequest(`https://lupa.example${path}`, { headers }));

const policyOf = (response: Response) => response.headers.get('content-security-policy') ?? '';
const nonceOf = (response: Response) =>
  /'nonce-([^']+)'/.exec(policyOf(response))?.[1] ?? 'no nonce';
/** What the page gets to see: Next.js passes on changed request headers under this name. */
const passedOn = (response: Response, name: string) =>
  response.headers.get(`x-middleware-request-${name}`);

describe('the nonce of a page', () => {
  it('is 16 random bytes, new for every response', () => {
    const nonces = Array.from({ length: 50 }, () => nonceOf(visit('/en')));
    expect(new Set(nonces).size).toBe(50);
    for (const nonce of nonces) expect(Buffer.from(nonce, 'base64')).toHaveLength(16);
  });

  it('is the same in the policy that Next.js reads, in ours and in the response', () => {
    const response = visit('/en?ds=us');
    expect(passedOn(response, 'x-nonce')).toBe(nonceOf(response));
    expect(passedOn(response, 'content-security-policy')).toBe(policyOf(response));
  });

  it('is never one that the visitor sent', () => {
    const response = visit('/en', {
      'x-nonce': 'chosen',
      'content-security-policy': "script-src 'nonce-chosen'",
    });
    expect(passedOn(response, 'x-nonce')).toBe(nonceOf(response));
    expect(passedOn(response, 'content-security-policy')).toBe(policyOf(response));
    expect(nonceOf(response)).not.toBe('chosen');
  });
});

describe('the paths it covers', () => {
  const covered = (url: string) => doesProxyMatch({ config, url });

  it.each([
    '/',
    '/en',
    '/es/about',
    '/en/no-such-page',
    '/en/x.y',
    '/es/a.b/c',
    '/en/wp-login.php',
    '/apis',
  ])('%s is a page, and gets a policy', (path) => {
    expect(covered(path)).toBe(true);
  });

  it.each([
    '/api/query',
    '/_next/static/chunks/a.js',
    '/_vercel/insights/view',
    '/icon.svg',
    '/robots.txt',
  ])('%s is not', (path) => {
    expect(covered(path)).toBe(false);
  });

  // Next.js reads the matcher before it runs any code, so the languages are written out there.
  it('are those of every language', () => {
    for (const locale of routing.locales) expect(covered(`/${locale}/x.y`), locale).toBe(true);
  });
});

describe('the locale', () => {
  it('is still chosen from the browser, under a policy too', () => {
    const response = visit('/', { 'accept-language': 'es-CO' });
    expect(response.headers.get('location')).toBe('https://lupa.example/es');
    expect(policyOf(response)).toContain("frame-ancestors 'none'");
    expect(response.headers.get('set-cookie')).toBeNull();
  });
});
