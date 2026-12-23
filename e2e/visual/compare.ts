import { expect, type Page } from '@playwright/test';

import en from '../../messages/en.json' with { type: 'json' };
import es from '../../messages/es.json' with { type: 'json' };

const either = (...texts: string[]) => new RegExp(`^(${texts.join('|')})$`);
const LOADING = either(en.Explorer.loading, es.Explorer.loading);
const HOW_ANSWERED = either(en.Ask.how.title, es.Ask.how.title);

/** How long a page may take to load. A busy machine is slow, which is no difference in the picture. */
const PATIENCE = { timeout: 20_000 };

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

/**
 * Waits for what loads after the first paint: the views' files, and what is below an answer, which shows
 * nothing until it is there. Without this a picture could be taken too early, and then pass for good: the
 * comparison tries again until a frame matches, and an early frame always does.
 */
async function everythingIsThere(page: Page): Promise<void> {
  await page.waitForLoadState('networkidle');
  await expect(page.getByText(LOADING)).toHaveCount(0, PATIENCE);
  const isExplorer = (await page.getByRole('tablist').count()) > 0;
  if (isExplorer) await expect(page.getByText(HOW_ANSWERED)).toBeVisible(PATIENCE);
  await page.evaluate(() => document.fonts.ready);
}

/** Compares the whole page with its picture. The one way to do it (test/visual-tolerance.test.ts). */
export async function comparePage(page: Page, name: string): Promise<void> {
  await everythingIsThere(page);
  await normalizeVersion(page);
  await expect(page).toHaveScreenshot(`${name}.png`, { fullPage: true });
}
