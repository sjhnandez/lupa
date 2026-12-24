import { LOCALES, PAGES, expect, expectNoAxeViolations, test } from './fixtures';

const TITLES = {
  en: [
    'Explore your spending',
    'How well the AI works',
    'Usage and cost',
    'How it works',
    'Accessibility',
  ],
  es: [
    'Explora tus gastos',
    'Qué tan bien funciona la IA',
    'Uso y costo',
    'Cómo funciona',
    'Accesibilidad',
  ],
} as const;

test.describe('every page, in both languages', () => {
  for (const locale of LOCALES) {
    PAGES.forEach((path, index) => {
      test(`/${locale}${path} has one h1, the right language and no axe violations`, async ({
        page,
      }) => {
        await page.goto(`/${locale}${path}`);
        await expect(page.locator('html')).toHaveAttribute('lang', locale);
        await expect(page.getByRole('heading', { level: 1 })).toHaveText(
          TITLES[locale][index] ?? '',
        );
        await expect(page.locator('h1')).toHaveCount(1);
        // The explorer has the site's own.
        await expect(page).toHaveTitle(
          path === '' ? /^Lupa/ : `${TITLES[locale][index] ?? ''} · Lupa`,
        );
        await expect(page.getByRole('banner')).toBeVisible();
        await expect(page.getByRole('main')).toBeVisible();
        await expect(page.getByRole('contentinfo')).toBeVisible();
        await expectNoAxeViolations(page);
      });
    });
  }

  for (const path of PAGES) {
    test(`${path || '/'} has no axe violations in the dark theme`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: 'dark' });
      for (const locale of LOCALES) {
        await page.goto(`/${locale}${path}`);
        await expectNoAxeViolations(page);
      }
    });
  }
});

test.describe('locale', () => {
  test('the root redirects to English for an English browser', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveURL(/\/en$/);
  });

  test.describe('with a Spanish browser', () => {
    test.use({ locale: 'es-CO' });

    test('the root redirects to Spanish', async ({ page }) => {
      await page.goto('/');
      await expect(page).toHaveURL(/\/es$/);
      await expect(page.locator('html')).toHaveAttribute('lang', 'es');
    });
  });

  test('switching language keeps the page and sets no cookie', async ({ page, context }) => {
    await page.goto('/en/about');
    await page.getByRole('link', { name: /ES · Español/ }).click();
    await expect(page).toHaveURL(/\/es\/about\?ds=us$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Cómo funciona');
    expect(await context.cookies()).toEqual([]);
  });

  test.describe('an unknown path', () => {
    test.use({ allowedConsoleErrors: [/status of 404/] });

    test('shows the localized not-found page with a 404', async ({ page }) => {
      const response = await page.goto('/es/no-existe');
      expect(response?.status()).toBe(404);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Página no encontrada');
      await expect(page).toHaveTitle('Página no encontrada · Lupa');
      await expectNoAxeViolations(page);
    });
  });
});

test('search engines get one set of links to the languages of a page', async ({ page }) => {
  const response = await page.goto('/es/about?ds=us');
  expect(response?.headers().link ?? '').not.toContain('hreflang');
  const links = await page
    .locator('link[rel=canonical], link[rel=alternate][hreflang]')
    .evaluateAll((all) =>
      all.map((link) => {
        const { rel, hreflang, href } = link as HTMLLinkElement;
        return `${hreflang || rel} ${href}`;
      }),
    );
  expect(links.sort()).toEqual([
    'canonical https://lupa.superseb.xyz/es/about',
    'en https://lupa.superseb.xyz/en/about',
    'es https://lupa.superseb.xyz/es/about',
    'x-default https://lupa.superseb.xyz/en/about',
  ]);
});

for (const [locale, headline] of [
  ['en', 'Ask about your spending'],
  ['es', 'Pregunta por tus gastos'],
] as const) {
  test(`a shared link shows a picture in the page's language: ${locale}`, async ({ page }) => {
    await page.goto(`/${locale}/about`);
    const tag = (name: string) =>
      page.locator(`meta[property="og:${name}"]`).getAttribute('content');
    expect(await tag('image:alt')).toContain(headline);
    expect(await tag('image')).toBe(`https://lupa.superseb.xyz/${locale}/og.png`);

    const response = await page.request.get(`/${locale}/og.png`);
    expect(response.status()).toBe(200);
    expect(response.headers()['content-type']).toBe('image/png');
    // A PNG gives its width and height in bytes 16 to 23.
    const png = await response.body();
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
  });
}

// A name with a dot passes the proxy by. Each one drawn would be stored, and there is no end to them.
test('no picture is drawn for a language that Lupa lacks', async ({ request }) => {
  for (const path of ['/a1.b/og.png', '/fr.x/og.png']) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(404);
    expect(response.headers()['content-type'], path).not.toContain('image');
  }
});

test.describe('theme', () => {
  test('an explicit choice survives a reload, and matching the system clears it', async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/en');
    const html = page.locator('html');

    await page.getByRole('button', { name: 'Switch to dark theme' }).click();
    await expect(html).toHaveAttribute('data-theme', 'dark');

    await page.reload();
    await expect(html).toHaveAttribute('data-theme', 'dark');

    await page.getByRole('button', { name: 'Switch to light theme' }).click();
    await expect(html).not.toHaveAttribute('data-theme', /.+/);
  });

  test('follows the system when nothing was chosen', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto('/en');
    await expect(page.getByRole('button', { name: 'Switch to light theme' })).toBeVisible();
  });
});

test.describe('keyboard', () => {
  test.skip(({ isMobile }) => isMobile, 'Keyboard journeys run on the desktop browsers');

  test('the skip link comes first and moves focus to the main content', async ({
    page,
    browserName,
  }) => {
    await page.goto('/en');
    // WebKit only tabs to links when "Press Tab to highlight each item" is on; Alt+Tab always does.
    const tab = browserName === 'webkit' ? 'Alt+Tab' : 'Tab';
    await page.keyboard.press(tab);
    const skip = page.getByRole('link', { name: 'Skip to main content' });
    await expect(skip).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('#main')).toBeFocused();
  });

  test('the explorer has another, past its filters to the results', async ({
    page,
    browserName,
  }) => {
    await page.goto('/en');
    const tab = browserName === 'webkit' ? 'Alt+Tab' : 'Tab';
    await page.locator('#main').focus();
    await page.keyboard.press(tab);
    await expect(page.getByRole('link', { name: 'Skip to the results' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('region', { name: 'Results' })).toBeFocused();
  });

  for (const name of ['Skip to main content', 'Skip to the results']) {
    test(`Back still goes to the view before after "${name}"`, async ({ page }) => {
      await page.goto('/en');
      await page.waitForLoadState('networkidle');
      await page.getByRole('link', { name }).press('Enter');
      const heading = page
        .getByRole('region', { name: 'Results' })
        .getByRole('heading', { level: 2 });
      const opening = (await heading.textContent()) ?? '';
      await page.getByRole('tab', { name: 'Trend' }).click();
      await expect(heading).toHaveText('Spending by day this month.');
      await page.goBack();
      await expect(heading).toHaveText(opening);
    });
  }

  test('the header controls are reachable in order', async ({ page, browserName }) => {
    await page.goto('/en');
    const tab = browserName === 'webkit' ? 'Alt+Tab' : 'Tab';
    const names: string[] = [];
    for (let i = 0; i < 11; i += 1) {
      await page.keyboard.press(tab);
      names.push(
        await page.evaluate(() => {
          const el = document.activeElement as HTMLElement | null;
          return el?.getAttribute('aria-label') ?? el?.textContent.trim() ?? '';
        }),
      );
    }
    expect(names).toEqual([
      'Skip to main content',
      'Lupa',
      'EN · English',
      'ES · Español',
      'Switch to dark theme',
      'Austin · USD',
      'Barranquilla · COP',
      'How it works',
      'Evals',
      'Stats',
      'GitHub',
    ]);
  });
});
