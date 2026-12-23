import { LOCALES, expect, expectNoAxeViolations, test } from './fixtures';

/**
 * The /evals page on the production build. It shows whatever report is committed, so nothing here depends on
 * its numbers: src/components/evals/evals-content.test.tsx checks those on a made-up one.
 */

const AS_TABLE = { en: 'Show as table', es: 'Ver como tabla' } as const;

for (const locale of LOCALES) {
  test(`/${locale}/evals shows the models as bars and as tables`, async ({ page }) => {
    await page.goto(`/${locale}/evals`);
    await page.waitForLoadState('networkidle');
    const figures = await page.getByRole('figure').all();
    expect(figures.length).toBeGreaterThan(0);
    for (const figure of figures) {
      const bars = figure.getByRole('img', { name: /%/ });
      const models = await bars.count();
      expect(models).toBeGreaterThan(0);
      await bars.first().focus();
      const tooltip = figure.locator('.shadow-lg');
      await expect(tooltip).toContainText('%');
      await page.keyboard.press('Escape');
      await expect(tooltip).toHaveCount(0);

      await figure.getByRole('button', { name: AS_TABLE[locale] }).focus();
      await page.keyboard.press('Enter');
      await expect(figure.getByRole('row')).toHaveCount(models + 1);
    }
    await expectNoAxeViolations(page);
  });
}
