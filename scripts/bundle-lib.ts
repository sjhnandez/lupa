/**
 * The same-origin Next.js scripts a modern browser loads when it first opens a page, without
 * duplicates. Scripts marked `nomodule` (Next.js's legacy polyfills) are left out: browsers that
 * support ES modules never download them.
 */
export function firstLoadScripts(html: string): string[] {
  const found = new Set<string>();

  for (const match of html.matchAll(/<script\b[^>]*>/gi)) {
    const tag = match[0];
    const src = /\bsrc="([^"]+)"/i.exec(tag)?.[1];
    if (src !== undefined && !/\bnomodule\b/i.test(tag)) found.add(src);
  }

  for (const match of html.matchAll(/<link\b[^>]*>/gi)) {
    const tag = match[0];
    const isScriptPreload =
      /\brel="modulepreload"/i.test(tag) ||
      (/\brel="preload"/i.test(tag) && /\bas="script"/i.test(tag));
    const href = /\bhref="([^"]+)"/i.exec(tag)?.[1];
    if (isScriptPreload && href !== undefined) found.add(href);
  }

  return [...found].filter((src) => src.startsWith('/_next/static/'));
}
