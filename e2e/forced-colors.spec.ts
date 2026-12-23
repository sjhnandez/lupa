import type { Locator } from '@playwright/test';

import { encodeSpec } from '../src/core/encode';
import type { QuerySpec, View } from '../src/core/spec';

import { results } from './explorer-page';
import { expect, expectNoAxeViolations, test } from './fixtures';

/**
 * Forced colours, such as Windows contrast themes (plan 7.12): the visitor's few colours replace all of
 * ours, so what is told apart by colour must also differ in shape.
 */
test.skip(({ browserName }) => browserName === 'webkit', 'WebKit has no forced colours');
test.use({ colorScheme: 'dark' });

const period = { type: 'relative', unit: 'month', offset: 0, toDate: true } as const;
const filters: QuerySpec['filters'] = { period, direction: 'out' };
const link = (view: View) => `/en?s=${encodeSpec({ v: 1, filters, view })}`;

const css = (locator: Locator, property: string) =>
  locator.evaluate((element, name) => getComputedStyle(element).getPropertyValue(name), property);

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
});

test('the open tab is the only one with a line', async ({ page }) => {
  await page.goto('/en');
  const canvas = await css(page.locator('body'), 'background-color');
  const tab = (name: string) => css(page.getByRole('tab', { name }), 'border-bottom-color');
  expect(await tab('Breakdown')).not.toBe(canvas);
  for (const name of ['Transactions', 'Total', 'Trend', 'Compare']) {
    expect(await tab(name), name).toBe(canvas);
  }
});

test("what is switched off doesn't look like what works", async ({ page }) => {
  await page.goto('/en');
  const ask = page.getByRole('button', { name: 'Ask', exact: true });
  const [color, border] = [await css(ask, 'color'), await css(ask, 'border-top-color')];
  await ask.evaluate((button) => {
    (button as HTMLButtonElement).disabled = true;
  });
  expect(await css(ask, 'color')).not.toBe(color);
  expect(await css(ask, 'border-top-color')).not.toBe(border);
});

test('bars are drawn, and "Other" is hollow', async ({ page }) => {
  await page.goto(link({ kind: 'breakdown', metric: 'sum', by: 'merchant', limit: 3 }));
  const canvas = await css(page.locator('body'), 'background-color');
  const bar = (index: number) => results(page).getByRole('img').nth(index).locator('[style]');
  expect(await css(bar(0), 'background-color')).not.toBe(canvas);
  expect(await css(bar(3), 'background-color')).toBe(canvas);
  expect(await css(bar(3), 'border-top-width')).toBe('2px');
  expect(await css(bar(3), 'border-top-color')).not.toBe(canvas);
  await expectNoAxeViolations(page);
});

test('the two periods of a comparison are a ring and a dot', async ({ page }) => {
  await page.goto(
    link({
      kind: 'compare',
      metric: 'sum',
      with: { type: 'relative', unit: 'month', offset: -1 },
      by: 'parent_category',
    }),
  );
  const legend = results(page).getByRole('list', { name: 'Legend' }).getByRole('listitem');
  const before = legend.nth(0).locator('span').first();
  const now = legend.nth(1).locator('span').first();
  const canvas = await css(page.locator('body'), 'background-color');
  expect(await css(before, 'background-color')).toBe(canvas);
  expect(await css(before, 'border-top-color')).not.toBe(canvas);
  expect(await css(now, 'background-color')).not.toBe(canvas);
  await expectNoAxeViolations(page);
});

test('the average line is clear of the columns it crosses', async ({ page }) => {
  await page.goto(link({ kind: 'trend', metric: 'sum', bucket: 'week' }));
  const canvas = await css(page.locator('body'), 'background-color');
  expect(await css(results(page).locator('svg line'), 'stroke')).not.toBe(canvas);
  expect(await css(results(page).locator('[data-gap]').first(), 'background-color')).toBe(canvas);
});

test('the bars of the evals are drawn on a track with an edge', async ({ page }) => {
  await page.goto('/en/evals');
  const canvas = await css(page.locator('body'), 'background-color');
  const fill = page.getByRole('figure').first().getByRole('img').first().locator('[style]');
  const track = fill.locator('xpath=..');
  expect(await css(fill, 'background-color')).not.toBe(canvas);
  expect(await css(track, 'background-color')).toBe(canvas);
  expect(await css(track, 'border-top-width')).toBe('1px');
  await expectNoAxeViolations(page);
});

test('the three kinds of answer in /stats are full, hollow and striped, and one line is dashed', async ({
  page,
}) => {
  await page.goto('/en/stats');
  const canvas = await css(page.locator('body'), 'background-color');
  const part = (kind: string) => page.locator(`[data-part=${kind}]`).last();
  expect(await css(part('live'), 'background-color')).not.toBe(canvas);
  expect(await css(part('cache'), 'background-color')).toBe(canvas);
  expect(await css(part('cache'), 'border-top-width')).toBe('2px');
  expect(await css(part('recorded'), 'background-image')).toContain('repeating-linear-gradient');
  const line = (index: number) =>
    page.getByRole('figure', { name: 'Time to a new answer' }).locator('svg path').nth(index);
  expect(await css(line(0), 'stroke-dasharray')).not.toBe('none');
  expect(await css(line(1), 'stroke-dasharray')).toBe('none');
  await expectNoAxeViolations(page);
});
