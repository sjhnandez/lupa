import type { Locator, Page } from '@playwright/test';

import { choosePeriod, inFilters, menu, results, sentence, total } from './explorer-page';
import { collectErrors, expect, test } from './fixtures';

/** Whole visits to the explorer, from the first page on (plan 4.3, 10.1). Today is 2026-11-18. */

/** An amount on screen, in cents. Signs don't count: a table of expenses writes "-$4.17". */
const cents = (text: string | null) => Number((text ?? '').replace(/[^\d]/g, ''));
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
const open = async (page: Page, url: string) => {
  await page.goto(url);
  await page.waitForLoadState('networkidle');
};
const view = (page: Page, name: string) => page.getByRole('tab', { name }).click();

/** The amounts of a chart's table. */
async function tableAmounts(page: Page): Promise<number[]> {
  const toggle = results(page).getByRole('button', { name: 'Show as table' });
  await toggle.click();
  const rows = results(page).locator('tbody tr');
  // A trend's last row is the average of the others.
  const cells = rows.filter({ hasNotText: 'Average' }).locator('td:nth-child(2)');
  await expect(cells).not.toHaveCount(0);
  return (await cells.allTextContents()).map(cents);
}

test('exploring: every view of the same filters adds up to the same total', async ({ page }) => {
  await open(page, '/en');
  await choosePeriod(page, 'Last month');
  await inFilters(page, async (filters) => {
    await menu(filters, 'Category').click();
    await filters.getByRole('option', { name: 'Food and drink' }).click();
    await page.keyboard.press('Escape');
  });
  await expect(sentence(page)).toHaveText('Spending on Food and drink by category last month.');
  await page.getByRole('combobox', { name: 'Group by' }).selectOption({ label: 'Subcategory' });
  await expect(sentence(page)).toHaveText('Spending on Food and drink by subcategory last month.');
  const spent = cents(await total(page, 'Money out').textContent());
  const count = Number(await total(page, 'Transactions').textContent());
  expect(spent).toBeGreaterThan(0);
  expect(sum(await tableAmounts(page))).toBe(spent);

  await view(page, 'Trend');
  await expect(sentence(page)).toHaveText('Spending on Food and drink by day last month.');
  await expect(total(page, 'Transactions')).toHaveText(String(count));
  expect(sum(await tableAmounts(page))).toBe(spent);

  await view(page, 'Total');
  await expect(results(page).locator('p.text-5xl')).toBeVisible();
  expect(cents(await results(page).locator('p.text-5xl').textContent())).toBe(spent);

  await view(page, 'Compare');
  const current = results(page).locator('dt', { hasText: 'Oct 1' }).locator('xpath=..//dd[1]');
  expect(cents(await current.first().textContent())).toBe(spent);

  await view(page, 'Transactions');
  const amounts: number[] = [];
  for (let left = count; left > 0; left -= 50) {
    const rows = results(page).locator('tbody tr');
    await expect(rows).toHaveCount(Math.min(left, 50));
    amounts.push(...(await rows.locator('td:nth-child(5)').allTextContents()).map(cents));
    if (left <= 50) break;
    const pageNumber = (count - left) / 50 + 2;
    await results(page).getByRole('button', { name: 'Next' }).click();
    await expect(results(page)).toContainText(`page ${String(pageNumber)} of`);
  }
  expect(amounts).toHaveLength(count);
  expect(sum(amounts)).toBe(spent);
});

test('sharing: a link opens the same view for someone with other settings', async ({
  page,
  browser,
}) => {
  await open(page, '/en');
  await choosePeriod(page, 'This year');
  await view(page, 'Transactions');
  await page.getByRole('combobox', { name: 'Order' }).selectOption('largest');
  await expect(sentence(page)).toHaveText('Largest expenses this year.');
  await results(page).getByRole('button', { name: 'Next' }).click();
  await expect(results(page)).toContainText('51–100, page 2 of');
  const spent = await total(page, 'Money out').textContent();
  const rows = (at: Page) => results(at).locator('tbody tr');
  const first = await rows(page).first().innerText();

  const context = await browser.newContext({ locale: 'es-CO', colorScheme: 'dark' });
  const other = await context.newPage();
  const errors = collectErrors(other);
  await open(other, page.url());
  await expect(sentence(other)).toHaveText('Largest expenses this year.');
  await expect(results(other)).toContainText('51–100, page 2 of');
  await expect(total(other, 'Money out')).toHaveText(spent ?? '');
  expect(await rows(other).first().innerText()).toBe(first);

  // In their language: the same data, the same page, the same numbers.
  await other.getByRole('link', { name: /ES · Spanish/ }).click();
  await expect(other).toHaveURL(/\/es\?/);
  await expect(results(other)).toContainText('51–100, página 2 de');
  expect(cents(await total(other, 'Dinero que salió').textContent())).toBe(cents(spent));
  expect(errors, 'console errors').toEqual([]);
  await context.close();
});

test.describe('with the keyboard alone', () => {
  test.skip(({ isMobile }) => isMobile, 'Keyboard journeys run on the desktop browsers');

  /** WebKit only tabs to links when "Press Tab to highlight each item" is on; Alt+Tab always does. */
  const tabKey = (browserName: string) => (browserName === 'webkit' ? 'Alt+Tab' : 'Tab');

  test('a visit, from the skip link to a page of transactions in Spanish', async ({
    page,
    browserName,
  }) => {
    const tab = tabKey(browserName);
    const press = (...keys: string[]) =>
      keys.reduce((before, key) => before.then(() => page.keyboard.press(key)), Promise.resolve());
    /** Tabs to something, forwards or back, as a person would. */
    const reach = async (target: Locator, key = tab) => {
      for (let stops = 0; stops < 40; stops += 1) {
        await page.keyboard.press(key);
        if (await target.evaluate((element) => element === document.activeElement)) return;
      }
      throw new Error(`${String(target)} can't be reached with ${key}`);
    };
    const back = `Shift+${tab}`;
    const tabTo = (name: string) => page.getByRole('tab', { name });

    await open(page, '/en');
    await press(tab, 'Enter');
    await expect(page.locator('#main')).toBeFocused();

    await reach(menu(page, 'Period'));
    await press('Enter');
    await expect(page.getByRole('listbox', { name: 'Period' })).toBeFocused();
    await press('ArrowDown', 'Enter');
    await expect(sentence(page)).toHaveText('Spending by category last month.');

    await reach(tabTo('Breakdown'));
    await press('ArrowRight', 'Enter');
    await expect(sentence(page)).toHaveText('Spending by day last month.');
    const toggle = results(page).getByRole('button', { name: 'Show as table' });
    await expect(toggle).toBeVisible();
    await reach(toggle);
    await press(tab);
    await expect(results(page).getByRole('img', { name: /^Oct 31: / })).toBeFocused();
    await press('ArrowLeft');
    await expect(results(page).getByRole('img', { name: /^Oct 30: / })).toBeFocused();
    await press(back, 'Space');
    await expect(results(page).getByRole('table')).toBeVisible();
    await press(tab);
    await expect(results(page).getByRole('region', { name: 'Trend by day' })).toBeFocused();

    await reach(tabTo('Trend'), back);
    await press('Home', 'Enter');
    await expect(sentence(page)).toHaveText('Expenses last month, newest first.');
    const amount = results(page).getByRole('button', { name: 'Amount' });
    await expect(amount).toBeVisible();
    await reach(amount);
    await press('Enter');
    await expect(sentence(page)).toHaveText('Largest expenses last month.');
    await expect(amount).toBeFocused();
    await reach(results(page).getByRole('button', { name: 'Next' }));
    await press('Enter');
    await expect(results(page)).toContainText('page 2 of');
    // On from the top of the new page.
    await press(tab);
    await expect(results(page).getByRole('button', { name: 'Date' })).toBeFocused();

    await reach(page.getByRole('link', { name: /ES · Spanish/ }), back);
    await press('Enter');
    await expect(page).toHaveURL(/\/es\?/);
    await expect(results(page)).toContainText('página 2 de');
  });

  for (const name of ['Breakdown', 'Transactions']) {
    test(`the focus can be seen at every stop of ${name}`, async ({ page, browserName }) => {
      await open(page, '/en');
      await view(page, name);
      await expect(page.getByRole('tab', { name })).toHaveAttribute('aria-selected', 'true');
      // From the top again.
      await open(page, page.url());
      const seen: string[] = [];
      for (let stops = 0; stops < 80; stops += 1) {
        await page.keyboard.press(tabKey(browserName));
        const stop = await page.evaluate(() => {
          const element = document.activeElement;
          if (!element || element === document.body) return null;
          const { outlineStyle, outlineWidth } = getComputedStyle(element);
          const box = element.getBoundingClientRect();
          return {
            name: (element.getAttribute('aria-label') ?? element.textContent).trim().slice(0, 40),
            ring: outlineStyle !== 'none' && parseFloat(outlineWidth) >= 2,
            inside: box.bottom > 0 && box.top < window.innerHeight && box.width > 0,
            last: element.matches('footer a:last-child'),
          };
        });
        if (stop === null) break;
        expect(stop, stop.name).toMatchObject({ ring: true, inside: true });
        seen.push(stop.name);
        if (stop.last) break;
      }
      expect(seen.at(-1)).toBe('Accessibility');
      expect(seen.length).toBeGreaterThan(20);
    });
  }
});
