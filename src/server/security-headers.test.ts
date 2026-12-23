import { describe, expect, it } from 'vitest';

import nextConfig from '../../next.config';

import { API_POLICY, pagePolicy, SECURITY_HEADERS } from './security-headers';

const read = (policy: string) =>
  Object.fromEntries(
    policy.split('; ').map((directive) => {
      const [name = '', ...sources] = directive.split(' ');
      return [name, sources];
    }),
  );

const TURNSTILE = 'https://challenges.cloudflare.com';

describe('the policy of a page', () => {
  const policy = read(pagePolicy('abc123=='));

  it('runs only scripts with the nonce, and what they load', () => {
    expect(policy['script-src']).toEqual([
      "'self'",
      "'nonce-abc123=='",
      "'strict-dynamic'",
      TURNSTILE,
    ]);
  });

  it('lets no page put it in a frame, and only Turnstile into one', () => {
    expect(policy['frame-ancestors']).toEqual(["'none'"]);
    expect(policy['frame-src']).toEqual([TURNSTILE]);
  });

  it('allows inline styles as attributes only, for the marks of the charts', () => {
    const inline = Object.keys(policy).filter((name) => policy[name]?.includes("'unsafe-inline'"));
    expect(inline).toEqual(['style-src-attr']);
  });

  it('allows no eval, no plugin, no other base and no form that posts elsewhere', () => {
    expect(pagePolicy('abc123==')).not.toContain('unsafe-eval');
    expect(policy['object-src']).toEqual(["'none'"]);
    expect(policy['base-uri']).toEqual(["'none'"]);
    expect(policy['form-action']).toEqual(["'self'"]);
  });

  it('loads the rest from here, and images from the page itself too', () => {
    for (const name of ['default-src', 'style-src', 'font-src', 'connect-src'])
      expect(policy[name], name).toEqual(["'self'"]);
    expect(policy['img-src']).toEqual(["'self'", 'data:']);
  });

  it('asks nothing of other hosts than Turnstile', () => {
    const hosts = Object.values(policy)
      .flat()
      .filter((source) => !source.startsWith("'") && source !== 'data:');
    expect(new Set(hosts)).toEqual(new Set([TURNSTILE]));
  });

  it('is looser in development only, for the errors that React and Next.js show', () => {
    const dev = read(pagePolicy('abc123==', { dev: true }));
    expect(dev['script-src']).toContain("'unsafe-eval'");
    expect(dev['style-src']).toContain("'unsafe-inline'");
  });
});

describe('the headers of every response', () => {
  const sent = Object.fromEntries(SECURITY_HEADERS.map(({ key, value }) => [key, value]));

  it('are the ones of plan 10.4', () => {
    expect(sent).toEqual({
      'Strict-Transport-Security': 'max-age=63072000; includeSubDomains',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'X-Frame-Options': 'DENY',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
      'Cross-Origin-Opener-Policy': 'same-origin',
    });
  });

  it('go with every path, and the API gets a policy under which nothing loads', async () => {
    expect(await nextConfig.headers?.()).toEqual([
      { source: '/:path*', headers: SECURITY_HEADERS },
      {
        source: '/api/:path*',
        headers: [{ key: 'Content-Security-Policy', value: API_POLICY }],
      },
    ]);
    expect(read(API_POLICY)).toEqual({ 'default-src': ["'none'"], 'frame-ancestors': ["'none'"] });
  });
});
