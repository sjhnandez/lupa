import { expect, test } from '@playwright/test';

// Baselines for the skeleton: the explorer placeholder in both languages and both themes.
// M2 replaces these with the explorer's views (plan 10.1).
for (const locale of ['en', 'es'] as const) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`explorer, ${locale}, ${colorScheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      await page.goto(`/${locale}`);
      await page.evaluate(() => document.fonts.ready);
      await expect(page).toHaveScreenshot(`explorer-${locale}-${colorScheme}.png`, {
        fullPage: true,
      });
    });
  }
}
