import type { Page } from '@playwright/test';

import { encodeSpec } from '../src/core/encode';
import type { QuerySpec } from '../src/core/spec';

import { expect, expectNoAxeViolations, test } from './fixtures';

/** The explorer's URL, answers and history (plan 4.3 stories 8 and 9, 7.11). Today is 2026-11-18. */

const results = (page: Page) => page.getByRole('region', { name: /Results|Resultados/ });
const total = (page: Page, name: string) =>
  results(page).locator('dt', { hasText: name }).locator('xpath=following-sibling::dd');
const period = (page: Page) => page.getByRole('combobox', { name: /Period|Período/ });

const apiCalls = (page: Page) => {
  const urls: string[] = [];
  page.on('request', (request) => {
    const { pathname, search } = new URL(request.url());
    if (pathname.startsWith('/api/')) urls.push(pathname + search);
  });
  return urls;
};

test('opens on spending this month by category, answered by the server', async ({ page }) => {
  const calls = apiCalls(page);
  await page.goto('/en');
  await expect(results(page).locator('p').first()).toHaveText('Spending by category this month.');
  await expect(results(page)).toContainText('Nov 1 – 17, 2026');
  await expect(total(page, 'Money out')).toHaveText(/^\$[\d,]+\.\d\d$/);
  await expect(results(page).getByRole('row')).not.toHaveCount(0);
  await page.waitForLoadState('networkidle');
  expect(calls).toEqual([]);
  await expectNoAxeViolations(page);
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('the first answer is in the page', async ({ page }) => {
    await page.goto('/es');
    await expect(results(page).locator('p').first()).toHaveText('Gastos por categoría este mes.');
    await expect(total(page, 'Dinero que salió')).toHaveText(/^\$\s[\d.]+$/);
  });
});

test('a new period changes the URL and the answer, and Back and Forward move between them', async ({
  page,
}) => {
  await page.goto('/en');
  const thisMonth = await total(page, 'Money out').textContent();

  await period(page).selectOption({ label: 'Last month' });
  await expect(page).toHaveURL(/\/en\?s=/);
  await expect(results(page)).toContainText('Oct 1 – 31, 2026');
  const lastMonth = await total(page, 'Money out').textContent();
  expect(lastMonth).not.toBe(thisMonth);

  // Changes within a second of each other are one step in the history.
  await page.waitForTimeout(1100);
  await period(page).selectOption({ label: 'This year' });
  await expect(results(page)).toContainText('Jan 1 – Nov 17, 2026');

  await page.goBack();
  await expect(period(page)).toHaveValue('lastMonth');
  await expect(total(page, 'Money out')).toHaveText(lastMonth ?? '');
  await page.goBack();
  await expect(page).toHaveURL(/\/en$/);
  await expect(period(page)).toHaveValue('thisMonth');
  await expect(total(page, 'Money out')).toHaveText(thisMonth ?? '');
  await page.goForward();
  await expect(total(page, 'Money out')).toHaveText(lastMonth ?? '');

  // The link alone gives the same view: after a reload, and in the other language.
  await page.reload();
  await expect(period(page)).toHaveValue('lastMonth');
  await expect(total(page, 'Money out')).toHaveText(lastMonth ?? '');
  await page.getByRole('link', { name: /ES · Spanish/ }).click();
  await expect(page).toHaveURL(/\/es\?.*s=/);
  await expect(results(page).locator('p').first()).toHaveText(
    'Gastos por categoría el mes pasado.',
  );
  await expect(results(page)).toContainText('oct de 2026');
});

test('Back from another page returns to the view that was left', async ({ page }) => {
  await page.goto('/en');
  await period(page).selectOption({ label: 'Last month' });
  await expect(results(page)).toContainText('Oct 1 – 31, 2026');
  const lastMonth = await total(page, 'Money out').textContent();

  await page.getByRole('link', { name: 'How it works' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('How it works');
  await page.goBack();
  await expect(period(page)).toHaveValue('lastMonth');
  await expect(total(page, 'Money out')).toHaveText(lastMonth ?? '');
});

test('the other dataset opens on its default view', async ({ page }) => {
  await page.goto('/en');
  await period(page).selectOption({ label: 'Last month' });
  await expect(results(page)).toContainText('Oct 1 – 31, 2026');
  await page.getByRole('link', { name: 'Barranquilla · COP' }).click();
  await expect(page).toHaveURL(/\/en\?ds=co$/);
  await expect(period(page)).toHaveValue('thisMonth');
  await expect(total(page, 'Money out')).toHaveText(/^COP\s[\d,]+$/);
});

test('keeps the previous answer in place, dimmed, while the next one loads', async ({ page }) => {
  await page.goto('/en');
  const before = await total(page, 'Money out').textContent();
  const top = await total(page, 'Money out').evaluate((e) => e.getBoundingClientRect().top);

  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/query?*', async (route) => {
    await held;
    await route.continue();
  });
  await period(page).selectOption({ label: 'Last month' });

  const frame = results(page).locator('> div');
  await expect(frame).toHaveCSS('opacity', '0.6');
  await expect(total(page, 'Money out')).toHaveText(before ?? '');
  await expect(results(page)).toHaveAttribute('aria-busy', 'true');
  expect(await total(page, 'Money out').evaluate((e) => e.getBoundingClientRect().top)).toBe(top);

  release();
  await expect(frame).toHaveCSS('opacity', '1');
  await expect(total(page, 'Money out')).not.toHaveText(before ?? '');
  await expect(page.getByRole('status')).toContainText('Updated. Money out: $');
});

test.describe('when the answer fails', () => {
  test.use({ allowedConsoleErrors: [/status of 500/] });

  test('it says so, and trying again works', async ({ page }) => {
    await page.goto('/en');
    let broken = true;
    await page.route('**/api/query?*', (route) =>
      broken ? route.fulfill({ status: 500, json: { error: 'internal' } }) : route.continue(),
    );
    await period(page).selectOption({ label: 'Last month' });
    await expect(page.getByRole('alert').filter({ hasText: "didn't load" })).toBeVisible();
    await expectNoAxeViolations(page);
    broken = false;
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(results(page)).toContainText('Oct 1 – 31, 2026');
    await expect(results(page)).toBeFocused();
  });
});

test('opens a shared link as it was, and asks no AI about its question', async ({ page }) => {
  const calls = apiCalls(page);
  const spec: QuerySpec = {
    v: 1,
    filters: {
      period: { type: 'range', from: '2026-08-01', to: '2026-08-31' },
      categories: { include: ['coffee'] },
      direction: 'out',
    },
    view: { kind: 'total', metric: 'sum' },
  };
  const query = new URLSearchParams({ ds: 'co', s: encodeSpec(spec), q: '¿Cuánto en café?' });
  await page.goto(`/en?${query.toString()}`);
  await expect(results(page).locator('p').first()).toHaveText(
    /^Total spending on Coffee from August 1.*2026\.$/,
  );
  await expect(total(page, 'Money out')).toHaveText(/^COP\s[\d,]+$/);
  await expect(period(page)).toHaveValue('other');
  await page.waitForLoadState('networkidle');
  expect(calls).toEqual([]);
  expect(new URL(page.url()).searchParams.get('q')).toBe('¿Cuánto en café?');
});

test('a broken link opens the default view, and the URL says so', async ({ page }) => {
  await page.goto('/es?ds=us&s=not-a-query&q=caf%C3%A9');
  await expect(page).toHaveURL(/\/es\?ds=us&q=caf%C3%A9$/);
  await expect(results(page).locator('p').first()).toHaveText('Gastos por categoría este mes.');
  await expect(total(page, 'Dinero que salió')).toHaveText(/^\$[\d,]+\.\d\d$/);
});

test.describe('with the keyboard', () => {
  test.skip(({ isMobile }) => isMobile, 'Keyboard journeys run on the desktop browsers');

  test('the period changes and keeps the focus', async ({ page }) => {
    await page.goto('/en');
    await period(page).focus();
    await page.keyboard.press('L');
    await expect(period(page)).toHaveValue('lastMonth');
    await expect(results(page)).toContainText('Oct 1 – 31, 2026');
    await expect(period(page)).toBeFocused();
  });
});
