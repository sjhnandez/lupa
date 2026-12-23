import type { Usage } from '../src/server/usage-types';
import { exampleUsage } from '../test/helpers/usage';

import { LOCALES, expect, expectNoAxeViolations, test } from './fixtures';

/** The /stats page on the made-up usage that scripts/with-test-db.ts puts in the database. */

const { total, unanswered } = exampleUsage.questions;

const TEXT = {
  en: {
    answers: 'Answers per day',
    latency: 'Time to a new answer',
    total: 'Questions in the last 30 days',
    unanswered: `${unanswered} got no answer`,
    asTable: 'Show as table',
    last: /^Nov 18 \(today, so far\): 8 answers\./,
    lastLatency: /^Nov 18 \(today, so far\): half took up to 1\.8/,
  },
  es: {
    answers: 'Respuestas por día',
    latency: 'Tiempo de una respuesta nueva',
    total: 'Preguntas en los últimos 30 días',
    unanswered: `${unanswered} sin respuesta`,
    asTable: 'Ver como tabla',
    last: /^18 de nov \(hoy, hasta ahora\): 8 respuestas\./,
    lastLatency: /^18 de nov \(hoy, hasta ahora\): la mitad tardó hasta 1,8/,
  },
} as const;

for (const locale of LOCALES) {
  const text = TEXT[locale];

  test(`/${locale}/stats shows its charts, to the keyboard and as tables`, async ({ page }) => {
    await page.goto(`/${locale}/stats`);
    await page.waitForLoadState('networkidle');
    await expect(page.getByText(text.total).locator('xpath=following-sibling::dd')).toHaveText([
      String(total),
      text.unanswered,
    ]);
    for (const [name, last] of [
      [text.answers, text.last],
      [text.latency, text.lastLatency],
    ] as const) {
      const figure = page.getByRole('figure', { name });
      const tooltip = figure.locator('.shadow-lg');
      await figure.getByRole('img', { name: last }).focus();
      await expect(tooltip).toBeVisible();
      const shown = await tooltip.textContent();
      await page.keyboard.press('ArrowLeft');
      await expect(tooltip).not.toHaveText(shown ?? '');
      await page.keyboard.press('Escape');
      await expect(tooltip).toHaveCount(0);
    }
    await expectNoAxeViolations(page);

    for (const button of await page.getByRole('button', { name: text.asTable }).all()) {
      await button.focus();
      await page.keyboard.press('Enter');
    }
    for (const name of [text.answers, text.latency]) {
      await expect(page.getByRole('figure', { name }).getByRole('row')).toHaveCount(31);
    }
    await expectNoAxeViolations(page);
  });
}

test('a tap on a day shows it, and a tap elsewhere hides it', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'a finger, on a phone');
  await page.goto('/en/stats');
  await page.waitForLoadState('networkidle');
  const plot = page.getByRole('figure', { name: 'Answers per day' }).getByRole('group');
  const box = await plot.boundingBox();
  if (!box) throw new Error('no chart');
  await plot.tap({ position: { x: 2, y: box.height / 2 } });
  await expect(plot.locator('.shadow-lg')).toContainText('3 answers');
  await page.getByRole('heading', { level: 1 }).tap();
  await expect(plot.locator('.shadow-lg')).toHaveCount(0);
});

test('/api/stats has the same numbers, for the CDN to keep up to 5 minutes', async ({
  request,
}) => {
  const response = await request.get('/api/stats');
  expect(response.status()).toBe(200);
  expect(response.headers()['cache-control']).toMatch(/^public, max-age=0, s-maxage=\d{1,3}$/);
  const usage = (await response.json()) as Usage;
  expect(usage.questions).toEqual(exampleUsage.questions);
  expect(usage.days).toHaveLength(30);
});
