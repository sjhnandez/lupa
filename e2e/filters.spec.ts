import { encodeSpec } from '../src/core/encode';
import type { QuerySpec } from '../src/core/spec';

import { inFilters, menu, results, sentence, total } from './explorer-page';
import { LOCALES, expect, expectNoAxeViolations, test } from './fixtures';

/** The filters and the view's controls (plan 4.5), with the mouse, the keyboard and a thumb. */

const link = (spec: Omit<QuerySpec, 'v'>) => `/en?s=${encodeSpec({ v: 1, ...spec })}`;

test('each filter narrows the answer and reads back in the sentence', async ({ page }) => {
  await page.goto('/en');
  await inFilters(page, async (filters) => {
    await menu(filters, 'Category').click();
    const field = filters.getByRole('combobox', { name: 'Search categories' });
    await field.fill('coff');
    await filters.getByRole('option', { name: 'Coffee' }).click();
    await field.press('Escape');
    await expect(menu(filters, 'Category')).toBeFocused();
    await expect(menu(filters, 'Category')).toHaveText('Coffee');

    await menu(filters, 'Merchant').click();
    await filters.getByRole('combobox', { name: 'Search merchants' }).fill('starbux');
    await filters.getByRole('option', { name: 'Starbucks' }).click();
    await page.keyboard.press('Escape');

    await filters.getByRole('combobox', { name: 'Account' }).selectOption({ index: 2 });

    await menu(filters, 'Amount').click();
    await filters.getByLabel('At least').fill('4');
    await filters.getByRole('button', { name: 'Apply' }).click();
  });
  await expect(sentence(page)).toHaveText(
    'Spending on Coffee at Starbucks using Credit card over $4 by category this month.',
  );

  // The URL alone brings all of it back.
  const count = await total(page, 'Transactions').textContent();
  await page.reload();
  await expect(total(page, 'Transactions')).toHaveText(count ?? '');
  await inFilters(page, async (filters) => {
    await expect(menu(filters, 'Merchant')).toHaveText('Starbucks');
    await expect(menu(filters, 'Amount')).toHaveText('$4 or more');
    await filters.getByRole('button', { name: 'Clear filters' }).click();
  });
  await expect(sentence(page)).toHaveText('Transactions by category across all dates.');
});

test('a range of dates', async ({ page }) => {
  await page.goto('/en');
  await inFilters(page, async (filters) => {
    await menu(filters, 'Period').click();
    await filters.getByLabel('From', { exact: true }).fill('2026-08-20');
    await filters.getByLabel('To', { exact: true }).fill('2026-08-10');
    await filters.getByRole('button', { name: 'Apply' }).click();
    const panel = filters.getByRole('dialog', { name: 'Period' });
    await expect(panel.getByRole('alert')).toContainText(
      'Choose dates from May 19, 2025 to Nov 18, 2026',
    );
    await filters.getByLabel('From', { exact: true }).fill('2026-08-01');
    await filters.getByRole('button', { name: 'Apply' }).click();
    await expect(panel).toHaveCount(0);
  });
  await expect(results(page)).toContainText('Aug 1 – 10, 2026');
});

test('conditions from a link have names, and can be removed', async ({ page }) => {
  await page.goto(
    link({
      filters: {
        categories: { exclude: ['rent'] },
        weekdays: ['sat', 'sun'],
        direction: 'out',
      },
      view: { kind: 'total', metric: 'sum' },
    }),
  );
  await expect(sentence(page)).toHaveText(/excluding Rent on weekends/);
  await page.getByRole('button', { name: 'Remove: Weekends' }).click();
  await expect(sentence(page)).not.toHaveText(/weekends/);
  await expect(page.getByRole('button', { name: 'Remove: Not Rent' })).toBeVisible();
});

test('the view changes with its tabs, and each has its own controls', async ({ page }) => {
  await page.goto('/en');
  await page.getByRole('tab', { name: 'Trend' }).click();
  await expect(sentence(page)).toHaveText('Spending by day this month.');
  await page.getByRole('combobox', { name: 'Every' }).selectOption('week');
  await expect(sentence(page)).toHaveText('Spending by week this month.');
  await page.getByRole('tab', { name: 'Compare' }).click();
  await expect(sentence(page)).toHaveText('Spending this month, compared with last month.');
  await page.getByRole('tab', { name: 'Total' }).click();
  await page.getByRole('combobox', { name: 'Show' }).selectOption('avg');
  await expect(sentence(page)).toHaveText('Average expense this month.');
  await page.getByRole('tab', { name: 'Transactions' }).click();
  await page.getByRole('combobox', { name: 'Order' }).selectOption('largest');
  await expect(sentence(page)).toHaveText('Largest expenses this month.');
});

test.describe('with the keyboard', () => {
  test.skip(({ isMobile }) => isMobile, 'Keyboard journeys run on the desktop browsers');

  test('every filter can be reached, used and left', async ({ page }) => {
    await page.goto('/en');
    await menu(page, 'Period').focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('listbox', { name: 'Period' })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(menu(page, 'Period')).toBeFocused();
    await expect(sentence(page)).toHaveText('Spending by category last month.');

    await menu(page, 'Category').focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('combobox', { name: 'Search categories' })).toBeFocused();
    await page.keyboard.type('trans');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(menu(page, 'Category')).toHaveText('Transport');
    await page.keyboard.press('Escape');
    await expect(menu(page, 'Category')).toBeFocused();
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await page.getByRole('tab', { name: 'Breakdown' }).focus();
    await page.keyboard.press('ArrowLeft');
    await expect(page.getByRole('tab', { name: 'Total' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(sentence(page)).toHaveText('Total spending on Transport last month.');
  });
});

const PANELS = {
  en: ['Period', 'Category', 'Merchant', 'Amount'],
  es: ['Período', 'Categoría', 'Comercio', 'Monto'],
} as const;

for (const locale of LOCALES) {
  test(`no panel has axe violations, in either theme, ${locale}`, async ({ page }) => {
    test.slow();
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      await page.goto(`/${locale}`);
      const button = page.getByRole('button', { name: /^(Filters|Filtros) \(/ });
      const phone = await button.isVisible();
      if (phone) await button.click();
      const filters = phone ? page.getByRole('dialog', { name: /^(Filters|Filtros)$/ }) : page;
      for (const name of PANELS[locale]) {
        await menu(filters, name).click();
        await expect(
          page.getByRole('dialog', { name }).locator('input, [role=listbox]').first(),
        ).toBeVisible();
        await expectNoAxeViolations(page);
        await page.keyboard.press('Escape');
        await expect(page.getByRole('dialog', { name })).toHaveCount(0);
      }
    }
  });
}

test.describe('after a new deployment', () => {
  test.use({ allowedConsoleErrors: [/Failed to load|ERR_FAILED|NetworkError|access control/] });

  test('a tab whose files are gone offers to reload', async ({ page }) => {
    await page.goto('/en');
    // A tab left open has loaded what loads by itself, as the details below the results do.
    await expect(page.getByText('How this was answered')).toBeVisible();
    await page.route('**/_next/static/chunks/**', (route) => route.abort());
    const button = page.getByRole('button', { name: /^Filters \(/ });
    const first = (await button.isVisible()) ? button : menu(page, 'Period');
    await first.click();
    await expect(page.getByRole('alert').filter({ hasText: "didn't load" })).toBeVisible();
    await page.unroute('**/_next/static/chunks/**');
    await page.getByRole('button', { name: 'Reload the page' }).click();
    await inFilters(page, async (filters) => {
      await menu(filters, 'Period').click();
      await expect(filters.getByRole('option', { name: 'Last month' })).toBeVisible();
      await page.keyboard.press('Escape');
    });
  });
});

test.describe('layout', () => {
  test.skip(({ isMobile }) => isMobile, 'These set their own window sizes');

  for (const locale of LOCALES) {
    test(`/${locale} shows its filters in one row on a desktop`, async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.goto(`/${locale}`);
      const tops = await page
        .getByRole('group', { name: /Filters|Filtros/ })
        .locator('button:visible, select:visible')
        .evaluateAll((all) => all.map((e) => Math.round(e.getBoundingClientRect().top)));
      expect(tops).toHaveLength(7);
      expect(new Set(tops).size).toBe(1);
    });

    test(`/${locale} panels stay inside the window at every width`, async ({ page }) => {
      for (const width of [320, 640, 768, 1024, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto(`/${locale}`);
        const button = page.getByRole('button', { name: /^(Filters|Filtros) \(/ });
        const phone = await button.isVisible();
        expect(phone).toBe(width < 640);
        if (phone) await button.click();
        const menus = page.locator('[aria-haspopup=dialog][aria-expanded]:visible');
        for (let i = 0; i < 4; i += 1) {
          await menus.nth(i).click();
          const panel = page.locator('[role=dialog]');
          await expect(panel.locator('input').first()).toBeVisible();
          const box = await panel.boundingBox();
          expect(box?.x, `${String(width)}, panel ${String(i)}`).toBeGreaterThanOrEqual(0);
          expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(width);
          const overflow = await panel.evaluate((e) => e.scrollWidth - e.clientWidth);
          expect(overflow, `${String(width)}, panel ${String(i)}`).toBeLessThanOrEqual(0);
          await page.keyboard.press('Escape');
        }
      }
    });
  }
});
