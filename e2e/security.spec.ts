import { expect, PAGES, test } from './fixtures';

/**
 * The security headers as a browser sees them (plan 10.4, docs/threat-model.md). That the policy blocks
 * nothing the app needs is what every other spec shows: a blocked script or style is a console error, and
 * those fail the test (fixtures.ts).
 */

const FIXED = {
  'strict-transport-security': 'max-age=63072000; includeSubDomains',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'x-frame-options': 'DENY',
};

const nonceIn = (policy = '') => /'nonce-([^']+)'/.exec(policy)?.[1];

for (const path of [...PAGES, '/no-such-page', '/no-such.page']) {
  test(`${path || '/'} has a nonce of its own on every script`, async ({ page, request }) => {
    const nonces: (string | undefined)[] = [];
    for (let visit = 0; visit < 2; visit++) {
      const response = await request.get(`/en${path}`);
      const headers = response.headers();
      expect(headers).toMatchObject(FIXED);
      expect(headers['permissions-policy']).toContain('camera=()');
      const nonce = nonceIn(headers['content-security-policy']);
      expect(nonce).toBeTruthy();
      nonces.push(nonce);

      // The browser's own parser reads the server's HTML. In a page that is open, it would hide the nonces.
      const onScripts = await page.evaluate(
        (html) =>
          [...new DOMParser().parseFromString(html, 'text/html').scripts].map((script) =>
            script.getAttribute('nonce'),
          ),
        await response.text(),
      );
      expect(onScripts.length).toBeGreaterThan(1);
      expect(new Set(onScripts)).toEqual(new Set([nonce]));
    }
    expect(nonces[0]).not.toBe(nonces[1]);
  });
}

test('the API, the files and what is no page at all have headers too', async ({
  page,
  request,
}) => {
  const api = (await request.get('/api/health')).headers();
  expect(api).toMatchObject(FIXED);
  expect(api['content-security-policy']).toBe("default-src 'none'; frame-ancestors 'none'");

  await page.goto('/en');
  const file = await page.locator('script[src]').first().getAttribute('src');
  expect((await request.get(file ?? '')).headers()).toMatchObject(FIXED);

  const nothing = await request.get('/wp-login.php');
  expect(nothing.status()).toBe(404);
  expect(nothing.headers()).toMatchObject(FIXED);
});

test.describe('a script that somebody got into the page', () => {
  // Each browser words it its own way.
  test.use({ allowedConsoleErrors: [/Content[- ]Security[- ]Policy/i] });

  test("doesn't run", async ({ page }) => {
    await page.route('https://evil.example/**', (route) =>
      route.fulfill({ contentType: 'text/javascript', body: 'window.ran = "from elsewhere"' }),
    );
    await page.goto('/en');
    // Written as markup, which is what an injection is. A script the page itself makes is trusted.
    const blocked = await page.evaluate(async () => {
      const directives: string[] = [];
      document.addEventListener('securitypolicyviolation', (event) => {
        directives.push(event.effectiveDirective);
      });
      const holder = document.createElement('div');
      holder.innerHTML =
        '<img src="data:," onerror="window.ran = 1"><iframe src="https://evil.example/"></iframe>' +
        '<iframe srcdoc="<script>parent.ran = 2</script>"></iframe>';
      document.body.append(holder);
      await new Promise((resolve) => setTimeout(resolve, 500));
      return directives;
    });
    expect(blocked).toContain('script-src-attr');
    expect(blocked).toContain('frame-src');
    expect(await page.evaluate(() => 'ran' in window)).toBe(false);
  });
});
