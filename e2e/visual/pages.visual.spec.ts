import { test } from '@playwright/test';

import { encodeSpec } from '../../src/core/encode';
import type { QuerySpec } from '../../src/core/spec';

import { comparePage } from './compare';

const thisMonth = { type: 'relative', unit: 'month', offset: 0, toDate: true } as const;
const lastMonth = { type: 'relative', unit: 'month', offset: -1 } as const;
const thisYear = { type: 'relative', unit: 'year', offset: 0, toDate: true } as const;

/** The explorer's other views (plan 10.1). The list is short, to keep its picture so. */
const VIEWS: Record<string, Omit<QuerySpec, 'v'>> = {
  days: {
    filters: { period: thisMonth, direction: 'out' },
    view: { kind: 'trend', metric: 'sum', bucket: 'day' },
  },
  months: {
    filters: { period: thisYear, direction: 'out' },
    view: { kind: 'trend', metric: 'sum', bucket: 'month' },
  },
  total: {
    filters: { period: thisMonth, direction: 'out' },
    view: { kind: 'total', metric: 'sum' },
  },
  comparison: {
    filters: { period: thisMonth, direction: 'out' },
    view: { kind: 'compare', metric: 'sum', with: lastMonth },
  },
  'comparison-grouped': {
    filters: { period: thisMonth, direction: 'out' },
    view: { kind: 'compare', metric: 'sum', with: lastMonth, by: 'parent_category' },
  },
  empty: {
    filters: { period: thisMonth, text: 'nothing like this' },
    view: { kind: 'total', metric: 'sum' },
  },
  list: {
    filters: { period: thisMonth, categories: { include: ['coffee'] } },
    view: { kind: 'list' },
  },
};

for (const [name, spec] of Object.entries(VIEWS)) {
  for (const locale of ['en', 'es'] as const) {
    for (const colorScheme of ['light', 'dark'] as const) {
      test(`${name}, ${locale}, ${colorScheme}`, async ({ page }) => {
        await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
        const ds = locale === 'es' ? 'co' : 'us';
        await page.goto(`/${locale}?ds=${ds}&s=${encodeSpec({ v: 1, ...spec })}`);
        await comparePage(page, `${name}-${locale}-${colorScheme}`);
      });
    }
  }
}

// Forced colours, as in a Windows contrast theme: shapes tell apart what colours no longer do.
for (const [name, view] of [
  ['breakdown', { kind: 'breakdown', metric: 'sum', by: 'merchant', limit: 5 }],
  ['months', VIEWS.months?.view],
  ['comparison-grouped', VIEWS['comparison-grouped']?.view],
] as const) {
  test(`${name}, forced colours`, async ({ page, isMobile }) => {
    test.skip(isMobile, 'the same on a phone');
    if (!view) throw new Error(`no such view: ${name}`);
    await page.emulateMedia({
      colorScheme: 'dark',
      forcedColors: 'active',
      reducedMotion: 'reduce',
    });
    const filters = { period: name === 'months' ? thisYear : thisMonth, direction: 'out' } as const;
    await page.goto(`/en?s=${encodeSpec({ v: 1, filters, view })}`);
    await comparePage(page, `${name}-forced-colors`);
  });
}

// The explorer as it opens, in both languages and both themes, the two content pages, and /stats on made-up
// usage. Not /evals: every new report would change its picture. Its stories cover it, on a made-up report.
for (const locale of ['en', 'es'] as const) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`explorer, ${locale}, ${colorScheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      await page.goto(`/${locale}`);
      await comparePage(page, `explorer-${locale}-${colorScheme}`);
    });
  }
}

for (const [path, locale, colorScheme] of [
  ['about', 'en', 'light'],
  ['accessibility', 'es', 'dark'],
  ['stats', 'en', 'light'],
  ['stats', 'es', 'dark'],
] as const) {
  test(`${path}, ${locale}, ${colorScheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await page.goto(`/${locale}/${path}`);
    await comparePage(page, `${path}-${locale}-${colorScheme}`);
  });
}
