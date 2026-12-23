import { encodeSpec } from '../src/core/encode';

import { LOCALES, PAGES, expect, test } from './fixtures';

/** The header's switches and the layout every page shares (plan 4.4, 4.5, 10.2). */

const current = (list: string) => `[aria-label="${list}"] [aria-current="true"]`;

test.describe('dataset', () => {
  test('follows the language until one is chosen', async ({ page }) => {
    await page.goto('/en');
    await expect(page.locator(current('Data'))).toHaveText('Austin · USD');
    await page.goto('/es');
    await expect(page.locator(current('Datos'))).toHaveText('Barranquilla · COP');
  });

  test('a choice goes in the URL and stays across pages and the back button', async ({ page }) => {
    await page.goto('/en');
    await page.getByRole('link', { name: 'Barranquilla · COP' }).click();
    await expect(page).toHaveURL(/\/en\?ds=co$/);
    await expect(page.locator(current('Data'))).toHaveText('Barranquilla · COP');

    await page.getByRole('link', { name: 'How it works' }).click();
    await expect(page).toHaveURL(/\/en\/about\?ds=co$/);
    await page.getByRole('link', { name: 'Lupa', exact: true }).click();
    await expect(page).toHaveURL(/\/en\?ds=co$/);

    await page.goBack();
    await page.goBack();
    await page.goBack();
    await expect(page).toHaveURL(/\/en$/);
    await expect(page.locator(current('Data'))).toHaveText('Austin · USD');
  });

  test('from another page, it opens the explorer', async ({ page }) => {
    await page.goto('/en/about');
    await page.getByRole('link', { name: 'Barranquilla · COP' }).click();
    await expect(page).toHaveURL(/\/en\?ds=co$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Explore your spending');
  });

  test('one that does not exist falls back to the default', async ({ page }) => {
    await page.goto('/es?ds=mx');
    await expect(page.locator(current('Datos'))).toHaveText('Barranquilla · COP');
  });
});

test.describe('before any script runs', () => {
  test.use({ javaScriptEnabled: false });

  test('the header already knows the dataset, the query and the question', async ({ page }) => {
    await page.goto('/en/about?ds=co&s=abc&q=coffee');
    await expect(page.locator(current('Data'))).toHaveText('Barranquilla · COP');
    const href = (name: string | RegExp) =>
      page.getByRole('banner').getByRole('link', { name }).getAttribute('href');
    expect(await href('Lupa')).toBe('/en?ds=co');
    expect(await href('Stats')).toBe('/en/stats?ds=co');
    expect(await href(/ES · Español/)).toBe('/es/about?ds=co&s=abc&q=coffee');
    await page.getByRole('link', { name: 'Austin · USD' }).click();
    await expect(page).toHaveURL(/\/en\?ds=us$/);
  });
});

test.describe('a page that does not exist', () => {
  test.use({ allowedConsoleErrors: [/status of 404/] });

  test('leads home with the same dataset', async ({ page }) => {
    await page.goto('/en/abuot?ds=co');
    await page.getByRole('link', { name: 'Go to the explorer' }).click();
    await expect(page).toHaveURL(/\/en\?ds=co$/);
  });
});

test.describe('language', () => {
  test('switching keeps the dataset on screen, even when none was chosen', async ({ page }) => {
    await page.goto('/en');
    await page.getByRole('link', { name: /ES · Español/ }).click();
    await expect(page).toHaveURL(/\/es\?ds=us$/);
    await expect(page.locator(current('Datos'))).toHaveText('Austin · USD');

    await page.getByRole('link', { name: /EN · English/ }).click();
    await expect(page).toHaveURL(/\/en\?ds=us$/);
    await expect(page.locator(current('Data'))).toHaveText('Austin · USD');
  });

  test('switching keeps the query and the question', async ({ page }) => {
    const s = encodeSpec({ v: 1, filters: { direction: 'in' }, view: { kind: 'list' } });
    const query = { ds: 'co', s, q: '¿Cuánto gasté en café & té?' };
    await page.goto(`/en?${new URLSearchParams(query).toString()}`);
    await page.getByRole('link', { name: /ES · Español/ }).click();
    await expect(page).toHaveURL(/\/es\?/);
    expect(Object.fromEntries(new URL(page.url()).searchParams)).toEqual(query);
  });
});

/** The spacing a reader may ask for (WCAG 1.4.12). A style sheet made by script: the policy allows it. */
function spaceOut(): void {
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(
    `* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important }
     p { margin-bottom: 2em !important }`,
  );
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
}

/** Text that its own box cuts off or that leaves its button, and whether the page scrolls sideways. */
function cutText(): string[] {
  const root = document.documentElement;
  const cut = root.scrollWidth > root.clientWidth ? ['the page scrolls sideways'] : [];
  for (const element of document.body.querySelectorAll<HTMLElement>('*')) {
    const hasText = [...element.childNodes].some(
      (node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim(),
    );
    const box = element.getBoundingClientRect();
    // One pixel wide: text for screen readers only.
    if (!hasText || box.width <= 1 || element.closest('.sr-only, svg, script, [hidden]')) continue;
    const { overflowX, overflowY } = getComputedStyle(element);
    const hides = [overflowX, overflowY].some((value) => value === 'hidden' || value === 'clip');
    const text = document.createRange();
    text.selectNodeContents(element);
    const { right, bottom } = text.getBoundingClientRect();
    if (
      (hides &&
        (element.scrollWidth > element.clientWidth + 1 ||
          element.scrollHeight > element.clientHeight + 1)) ||
      (element.tagName === 'BUTTON' && (right > box.right + 1 || bottom > box.bottom + 1))
    ) {
      cut.push(element.textContent.trim().slice(0, 60));
    }
  }
  return cut;
}

test.describe('layout', () => {
  test.skip(({ isMobile }) => isMobile, 'These set their own window sizes');

  for (const locale of LOCALES) {
    test(`/${locale} pages fit a window 320 pixels wide`, async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 640 });
      for (const path of PAGES) {
        await page.goto(`/${locale}${path}`);
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(overflow, path).toBe(0);
      }
    });

    test(`/${locale} pages keep their text with more space around it`, async ({ page }) => {
      test.slow();
      for (const width of [320, 640, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        for (const path of PAGES) {
          await page.goto(`/${locale}${path}`);
          await page.evaluate(spaceOut);
          expect(
            await page.evaluate(cutText),
            `/${locale}${path} at ${width.toString()} px`,
          ).toEqual([]);
        }
      }
    });

    for (const width of [320, 390, 768, 1280]) {
      test(`/${locale} shows its header in the tab order at ${width} pixels`, async ({ page }) => {
        await page.setViewportSize({ width, height: 800 });
        await page.goto(`/${locale}`);
        const items = await page
          .getByRole('banner')
          .locator('a, button')
          .evaluateAll((elements) =>
            elements.map((element) => {
              const { left, right, top, bottom } = element.getBoundingClientRect();
              const name = element.getAttribute('aria-label') ?? element.textContent;
              return { name, left, right, top, bottom };
            }),
          );
        expect(items).toHaveLength(10);
        // Each one is to the right of the one before, or on a row below it. Neighbours can touch,
        // and Firefox rounds their shared edge differently for each, so a pixel doesn't count.
        for (const [i, item] of items.entries()) {
          const before = items[i - 1];
          if (!before) continue;
          const sameRow = item.top < before.bottom - 1 && before.top < item.bottom - 1;
          expect(
            sameRow ? item.left > before.right - 1 : item.top > before.bottom - 1,
            `${before.name}, then ${item.name}`,
          ).toBe(true);
        }
      });
    }
  }
});

test('the footer leads to the accessibility statement', async ({ page }) => {
  await page.goto('/es?ds=us');
  await page.getByRole('contentinfo').getByRole('link', { name: 'Accesibilidad' }).click();
  await expect(page).toHaveURL(/\/es\/accessibility\?ds=us$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Accesibilidad');
});
