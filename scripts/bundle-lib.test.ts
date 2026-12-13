import { describe, expect, it } from 'vitest';

import { firstLoadScripts } from './bundle-lib.ts';

describe('firstLoadScripts', () => {
  it('collects script sources and script preloads once each', () => {
    const html = [
      '<script src="/_next/static/chunks/a.js" async=""></script>',
      '<script src="/_next/static/chunks/b.js"></script>',
      '<link rel="preload" as="script" fetchPriority="low" href="/_next/static/chunks/b.js"/>',
      '<link rel="modulepreload" href="/_next/static/chunks/c.js"/>',
    ].join('');
    expect(firstLoadScripts(html)).toEqual([
      '/_next/static/chunks/a.js',
      '/_next/static/chunks/b.js',
      '/_next/static/chunks/c.js',
    ]);
  });

  it('leaves out the legacy polyfills that modern browsers never download', () => {
    const html = [
      '<script src="/_next/static/chunks/polyfills.js" noModule=""></script>',
      '<script nomodule src="/_next/static/chunks/legacy.js"></script>',
      '<script src="/_next/static/chunks/app.js"></script>',
    ].join('');
    expect(firstLoadScripts(html)).toEqual(['/_next/static/chunks/app.js']);
  });

  it('ignores inline scripts, other preloads and third-party scripts', () => {
    const html = [
      '<script>window.x = 1</script>',
      '<link rel="preload" as="font" href="/_next/static/media/font.woff2"/>',
      '<link rel="stylesheet" href="/_next/static/chunks/app.css"/>',
      '<script src="https://challenges.cloudflare.com/turnstile/v0/api.js"></script>',
    ].join('');
    expect(firstLoadScripts(html)).toEqual([]);
  });
});
