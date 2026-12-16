import { expect, test, type Page } from '@playwright/test';

/**
 * The footer shows the app version, which every release pull request changes. A mask isn't
 * enough: a longer or wider version moves the links beside it. So the screenshots replace the
 * version with 0.0.0 first; the e2e and Storybook tests cover the real footer text.
 */
async function normalizeVersion(page: Page): Promise<void> {
  const link = page.getByRole('contentinfo').getByRole('link', { name: /^(Version|Versión) / });
  await expect(link).toBeVisible();
  await link.evaluate((element) => {
    element.textContent = element.textContent.replace(/\d+\.\d+\.\d+\S*/, '0.0.0');
  });
}

// Baselines for the shell: the explorer placeholder in both languages and both themes, and the two
// content pages. M2 replaces the first with the explorer's views (plan 10.1).
for (const locale of ['en', 'es'] as const) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`explorer, ${locale}, ${colorScheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      await page.goto(`/${locale}`);
      await page.evaluate(() => document.fonts.ready);
      await normalizeVersion(page);
      await expect(page).toHaveScreenshot(`explorer-${locale}-${colorScheme}.png`, {
        fullPage: true,
      });
    });
  }
}

for (const [path, locale, colorScheme] of [
  ['about', 'en', 'light'],
  ['accessibility', 'es', 'dark'],
] as const) {
  test(`${path}, ${locale}, ${colorScheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await page.goto(`/${locale}/${path}`);
    await page.evaluate(() => document.fonts.ready);
    await normalizeVersion(page);
    await expect(page).toHaveScreenshot(`${path}-${locale}-${colorScheme}.png`, {
      fullPage: true,
    });
  });
}
