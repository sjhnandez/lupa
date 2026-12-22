import type { Page } from '@playwright/test';

import { encodeSpec } from '../src/core/encode';
import type { QuerySpec, View } from '../src/core/spec';

import { results, sentence } from './explorer-page';
import { LOCALES, expect, expectNoAxeViolations, test } from './fixtures';

/** Every view, as a chart and as a table (plan 7.12). Today is 2026-11-18. */

const thisMonth = { type: 'relative', unit: 'month', offset: 0, toDate: true } as const;
const lastMonth = { type: 'relative', unit: 'month', offset: -1 } as const;
const spending: QuerySpec['filters'] = { period: thisMonth, direction: 'out' };
const query = (view: View, filters = spending) => `s=${encodeSpec({ v: 1, filters, view })}`;

const VIEWS = {
  breakdown: { kind: 'breakdown', metric: 'sum', by: 'merchant', limit: 5 },
  days: { kind: 'trend', metric: 'sum', bucket: 'day' },
  weeks: { kind: 'trend', metric: 'sum', bucket: 'week' },
  comparison: { kind: 'compare', metric: 'sum', with: lastMonth },
  'grouped comparison': { kind: 'compare', metric: 'sum', with: lastMonth, by: 'category' },
  total: { kind: 'total', metric: 'sum' },
  list: { kind: 'list' },
} as const satisfies Record<string, View>;

const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const tooltip = (page: Page) => results(page).locator('.shadow-lg');

/** Opens a view and waits for its file, without which it doesn't react yet. */
async function open(page: Page, view: View): Promise<void> {
  await page.goto(`/en?${query(view)}`);
  await page.waitForLoadState('networkidle');
}

for (const [locale, colorScheme] of LOCALES.flatMap((each) => [
  [each, 'light'] as const,
  [each, 'dark'] as const,
])) {
  test(`every view passes axe and fits 320 px, ${locale}, ${colorScheme}`, async ({ page }) => {
    test.slow();
    const ds = locale === 'es' ? 'co' : 'us';
    await page.emulateMedia({ colorScheme });
    for (const [name, view] of Object.entries(VIEWS)) {
      await test.step(name, async () => {
        await page.goto(`/${locale}?ds=${ds}&${query(view)}`);
        await expect(results(page).locator('figure, table, dl').last()).toBeVisible();
        await expect(results(page).getByText(/^(Loading|Cargando)…$/)).toHaveCount(0);
        await expectNoAxeViolations(page);

        const size = page.viewportSize();
        await page.setViewportSize({ width: 320, height: 700 });
        expect(await overflow(page), `${name} at 320 px`).toBeLessThanOrEqual(0);
        const toggle = results(page).getByRole('button', {
          name: /^(Show|Ver) (as|como) tabl[ea]$/,
        });
        if (await toggle.isVisible()) {
          await toggle.click();
          await expect(results(page).getByRole('table')).toBeVisible();
          expect(await overflow(page), `${name} as a table at 320 px`).toBeLessThanOrEqual(0);
          await expectNoAxeViolations(page);
        }
        if (size) await page.setViewportSize(size);
      });
    }
  });
}

test('the arrow keys read a chart, and Escape closes its tooltip', async ({ page }) => {
  await open(page, VIEWS.days);
  const newest = results(page).getByRole('img', {
    name: /^Nov 17: \$[\d,.]+, \d+ transactions?\.$/,
  });
  await newest.focus();
  await expect(tooltip(page)).toContainText('Nov 17');
  await page.keyboard.press('ArrowLeft');
  await expect(results(page).getByRole('img', { name: /^Nov 16: / })).toBeFocused();
  await expect(tooltip(page)).toContainText('Nov 16');
  await page.keyboard.press('Home');
  await expect(results(page).getByRole('img', { name: /^Nov 1: / })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(tooltip(page)).toHaveCount(0);
  await expect(results(page).getByRole('img', { name: /^Nov 1: / })).toBeFocused();
});

test.describe('with a mouse', () => {
  test.skip(({ isMobile }) => isMobile, 'phones have none');

  test('a tooltip stays while the pointer is on it, and covers no control', async ({ page }) => {
    await open(page, VIEWS.breakdown);
    const bars = results(page).getByRole('img');
    await bars.first().hover();
    await expect(tooltip(page)).toContainText('of the total');
    await tooltip(page).hover();
    await expect(tooltip(page)).toContainText('of the total');

    // From the first bar straight up to the button.
    await bars.first().hover({ position: { x: 5, y: 5 } });
    await results(page).getByRole('button', { name: 'Show as table' }).click();
    await expect(tooltip(page)).toHaveCount(0);
    await expect(results(page).getByRole('table')).toBeVisible();
  });

  test('the crosshair follows the pointer', async ({ page }) => {
    await open(page, VIEWS.days);
    const plot = results(page).getByRole('group', { name: /^Line/ });
    await plot.scrollIntoViewIfNeeded();
    const box = await plot.boundingBox();
    if (!box) throw new Error('no plot');
    await page.mouse.move(box.x + 3, box.y + 20);
    await expect(tooltip(page)).toContainText('Nov 1');
    await page.mouse.move(box.x + box.width - 3, box.y + 20);
    await expect(tooltip(page)).toContainText('Nov 17');
    await page.mouse.move(box.x - 60, box.y - 60);
    await expect(tooltip(page)).toHaveCount(0);
  });
});

test.describe('with a finger', () => {
  test.skip(({ isMobile }) => !isMobile, 'for phones');

  test('a tap shows a tooltip, and a tap elsewhere hides it', async ({ page }) => {
    await open(page, VIEWS.days);
    await results(page).getByRole('group', { name: /^Line/ }).tap();
    await expect(tooltip(page)).toContainText('Nov 9');
    await sentence(page).tap();
    await expect(tooltip(page)).toHaveCount(0);
  });

  test('a row gives its details', async ({ page }) => {
    await open(page, VIEWS.list);
    const details = results(page)
      .getByRole('button', { name: /^Details of / })
      .first();
    await details.tap();
    await expect(details).toHaveAttribute('aria-expanded', 'true');
    await expect(results(page).getByText('On the statement')).toBeVisible();
    expect(await overflow(page)).toBeLessThanOrEqual(0);
  });
});

test('a list sorts and turns its pages, and Back goes through them', async ({ page }) => {
  await open(page, VIEWS.list);
  const rows = results(page).getByRole('row');
  const amounts = async () =>
    (await results(page).getByRole('row').locator('td:nth-child(5)').allTextContents()).map(
      (text) => Number(text.replace(/[^\d.]/g, '')),
    );
  await expect(rows).toHaveCount(51);
  await results(page).getByRole('button', { name: 'Amount' }).click();
  await expect(page).toHaveURL((url) => !url.searchParams.has('page'));
  await expect(sentence(page)).toHaveText('Largest expenses this month.');
  await expect(results(page).getByRole('columnheader', { name: 'Amount' })).toHaveAttribute(
    'aria-sort',
    'descending',
  );
  const first = await amounts();
  expect(first).toEqual([...first].sort((a, b) => b - a));

  await results(page).getByRole('button', { name: 'Next' }).click();
  await expect(page).toHaveURL(/[?&]page=2\b/);
  await expect(results(page)).toContainText('page 2 of 2');
  // The keyboard goes on from the top of the new page, not from the top of the document.
  await expect(
    results(page).getByRole('group', { name: 'Largest expenses this month.' }),
  ).toBeFocused();
  const second = await amounts();
  expect(second[0]).toBeLessThanOrEqual(first.at(-1) ?? 0);

  // The link opens the same page, from the server.
  await page.reload();
  await expect(results(page)).toContainText('page 2 of 2');
  // The summary can come before the table, whose file loads on demand.
  await expect.poll(amounts).toEqual(second);
  await page.goBack();
  await expect(results(page)).toContainText('page 1 of 2');
  await expect.poll(amounts).toEqual(first);
});

test.describe('when a view fails to load', () => {
  test.use({
    allowedConsoleErrors: [/Failed to load|ERR_FAILED|ChunkLoadError|^Error$/],
  });

  test('the rest of the page still works', async ({ page }) => {
    await page.goto('/en');
    await page.waitForLoadState('networkidle');
    await page.route('**/_next/static/chunks/*.js', (route) => route.abort());
    await page.getByRole('tab', { name: 'Trend' }).click();
    await expect(sentence(page)).toHaveText('Spending by day this month.');
    await expect(results(page).getByRole('alert')).toContainText("This part didn't load.");
    await page.getByRole('tab', { name: 'Breakdown' }).click();
    await expect(results(page).getByRole('img', { name: /^Housing: / })).toBeVisible();
  });
});
