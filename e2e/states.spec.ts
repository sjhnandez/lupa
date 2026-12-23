import { encodeSpec } from '../src/core/encode';
import type { QuerySpec } from '../src/core/spec';

import { inFilters, menu, results, sentence, total } from './explorer-page';
import { LOCALES, expect, expectNoAxeViolations, test } from './fixtures';

/** When there is nothing to show (plan 4.6). Loading and errors are in explorer.spec.ts. Today is 2026-11-18. */

// The rent is paid on the 1st.
const rent: QuerySpec = {
  v: 1,
  filters: { period: { type: 'last_n_days', n: 3 }, categories: { include: ['rent'] } },
  view: { kind: 'total', metric: 'sum' },
};
const link = (spec: QuerySpec, locale = 'en', ds = 'us') =>
  `/${locale}?ds=${ds}&s=${encodeSpec(spec)}`;

test('nothing found: wider dates find it, and Back returns', async ({ page }) => {
  await page.goto(link(rent));
  const widen = results(page).getByRole('button', { name: 'Widen the date range' });
  await expect(results(page)).toContainText('No transactions match.');
  await page.waitForLoadState('networkidle');

  await widen.click();
  await expect(total(page, 'Transactions')).toHaveText(/^\d+$/);
  await expect(sentence(page)).toHaveText(/across all dates\.$/);
  await expect(results(page)).toBeFocused();
  await expect(page.getByRole('status').filter({ hasText: 'Updated.' })).toContainText(
    /^Updated\. .+\. Money out: \$/,
  );
  // The other filters stay.
  await inFilters(page, async (filters) => {
    await expect(menu(filters, 'Period')).toHaveText('All dates');
    await expect(menu(filters, 'Category')).toHaveText('Rent');
  });

  await page.goBack();
  await expect(results(page)).toContainText('No transactions match.');
  await expect(widen).toBeVisible();
});

test('still nothing across all dates: the filters are why', async ({ page }) => {
  await page.goto(link({ ...rent, filters: { ...rent.filters, text: 'zzz' } }));
  await page.waitForLoadState('networkidle');
  await results(page).getByRole('button', { name: 'Widen the date range' }).click();
  await results(page).getByRole('button', { name: 'Clear filters' }).click();
  await expect(total(page, 'Transactions')).toHaveText(/^[\d,]+$/);
  await expect(results(page)).toBeFocused();
});

for (const locale of LOCALES) {
  test(`nothing found passes axe, ${locale}`, async ({ page }) => {
    await page.goto(link(rent, locale, locale === 'es' ? 'co' : 'us'));
    await expect(
      results(page).getByRole('button', { name: /^(Widen the date range|Ampliar las fechas)$/ }),
    ).toBeVisible();
    await expectNoAxeViolations(page);
  });
}
