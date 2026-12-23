import { createHash } from 'node:crypto';

import type { Page, TestInfo } from '@playwright/test';

import { defaultSpec } from '../src/core/default-spec';
import { describeSpec } from '../src/core/describe';
import { encodeSpec } from '../src/core/encode';
import type { QuerySpec } from '../src/core/spec';
import { describeDataset } from '../src/data/catalog';
import { examples } from '../src/data/examples';

import { sentence } from './explorer-page';
import { expect, test } from './fixtures';

/**
 * Asking questions (plan 4.6, 10.1), against the production build with the fake AI and the kill switch
 * off (playwright.config.ts). Each test has an address of its own, since the limits are per visitor, and a
 * stand-in for Cloudflare's widget, since no test reaches Cloudflare. The server knows Cloudflare's test
 * secret's answer without asking (src/server/turnstile.ts). Today is 2026-11-18.
 */

const TODAY = '2026-11-18';
const MARKED = '[aria-describedby~="set-from-question"]';

/** Cloudflare's widget, as a stand-in that gives a token at once, or gives up. */
const widget = (passes: boolean) =>
  `window.turnstile = {
    render: (_, options) => {
      setTimeout(() => ${passes ? "options.callback('XXXX.DUMMY.TOKEN.XXXX')" : "options['error-callback']()"});
      return 'widget';
    },
    remove: () => undefined,
  };`;
const useWidget = (page: Page, passes: boolean) =>
  page.route('https://challenges.cloudflare.com/**', (route) =>
    route.fulfill({ contentType: 'text/javascript', body: widget(passes) }),
  );

/** An address in 10.0.0.0/8 for each test, project and attempt. */
function address({ testId, project, retry }: TestInfo): string {
  const [a = 0, b = 0, c = 0] = createHash('sha256')
    .update(`${testId} ${project.name} ${String(retry)}`)
    .digest();
  return `10.${String(a)}.${String(b)}.${String(c)}`;
}

test.beforeEach(async ({ page }, testInfo) => {
  await page.setExtraHTTPHeaders({ 'x-forwarded-for': address(testInfo) });
  await useWidget(page, true);
});

const box = (page: Page) =>
  page.getByRole('textbox', { name: /^(Ask about your spending|Pregunta por tus gastos)$/ });

/**
 * Opens the explorer, ready to take a question: until the page is hydrated, the form goes nowhere. Explain
 * is drawn only once it is.
 */
async function open(page: Page, path = '/en'): Promise<void> {
  await page.goto(path);
  await expect(page.getByRole('button', { name: /^(Explain|Explicar)$/ })).toBeVisible();
}

/** Types a question and sends it with Enter, and waits for the server's answer. */
async function ask(page: Page, question: string): Promise<void> {
  await box(page).fill(question);
  await Promise.all([
    page.waitForResponse((response) => new URL(response.url()).pathname === '/api/ask'),
    box(page).press('Enter'),
  ]);
}

const said = (spec: QuerySpec, datasetId: 'us' | 'co' = 'us', locale: 'en' | 'es' = 'en') =>
  describeSpec(spec, locale, describeDataset(datasetId)).sentence;

/** The ask bar's notice. Next's route announcer is an alert too, and stays empty. */
const alert = (page: Page) => page.locator('[role="alert"]:not(#__next-route-announcer__)');

/**
 * An example is first asked without a token, since a recorded answer needs none. Until the answers are
 * recorded (plan 8.6), the server turns that down with a 403, and the browser says so in the console.
 */
const UNRECORDED_EXAMPLE = /status of 403/;

test.describe('an example', () => {
  test.use({ allowedConsoleErrors: [UNRECORDED_EXAMPLE] });

  test('sets the view, marks what it set and says how it was answered', async ({ page }) => {
    await open(page);
    const [example] = examples('us', 'en', TODAY);
    if (!example) throw new Error('no example');
    await page
      .getByRole('list', { name: 'Examples' })
      .getByRole('button', { name: example.question })
      .click();

    await expect(sentence(page)).toHaveText(said(example.spec));
    await expect(page.locator(MARKED)).not.toHaveCount(0);
    await expect(page).toHaveURL(/[?&]q=/);
    await expect(box(page)).toHaveValue(example.question);

    const how = page.locator('details', { hasText: 'How this was answered' });
    await how.getByText('How this was answered').click();
    await expect(how).toContainText(example.question);
    // Another browser may have asked it first.
    await expect(how).toContainText(
      /New, from the AI|Stored, from the same question earlier today/,
    );
    await expect(
      page.getByText('Demo mode: answers come from a scripted stand-in, not the AI'),
    ).toBeVisible();
  });
});

test('a typed question becomes a view, and the focus stays in the box', async ({ page }) => {
  await open(page);
  await ask(page, 'Spending on groceries this month');
  await expect(sentence(page)).toHaveText(/Groceries/);
  await expect(page.locator(MARKED)).not.toHaveCount(0);
  await expect(box(page)).toBeFocused();
});

test('a question that needs a choice asks which, and the choice is the view', async ({ page }) => {
  await open(page);
  await ask(page, '#clarify Uber');
  const question = page.getByText('Which merchant did you mean?');
  await expect(question).toBeFocused();
  const options = page.locator('ul', { has: page.getByRole('button') }).filter({
    has: page.getByRole('button', { name: /Uber/ }),
  });
  const first = options.getByRole('button').first();
  const label = await first.textContent();
  await first.click();
  await expect(sentence(page)).toHaveText(label ?? '');
  await expect(question).toBeHidden();
});

test.describe('questions it does not answer', () => {
  test('off topic, from the fake as from a question it can not read', async ({ page }) => {
    await open(page);
    for (const question of ['#off anything', 'What is the capital of France?']) {
      await ask(page, question);
      await expect(alert(page)).toHaveText(
        'I can only answer questions about the transactions in this demo.',
      );
    }
    // The view stays as it was.
    await expect(sentence(page)).toHaveText('Spending by category this month.');
  });
});

test.describe('failures', () => {
  // The browser reports every 4xx and 5xx answer in the console, and these are on purpose.
  test.use({
    allowedConsoleErrors: [/Failed to load resource|NetworkError|ERR_INTERNET_DISCONNECTED/],
  });

  for (const [prefix, text] of [
    ['#busy', 'The AI is busy right now. Try again in a moment.'],
    ['#timeout', 'The AI is busy right now. Try again in a moment.'],
    ['#refused', 'The AI declined this question. Try rephrasing it.'],
    ['#invalid', "I couldn't turn that into a query. Try rephrasing it."],
  ] as const) {
    test(`${prefix} says so`, async ({ page }) => {
      await open(page);
      await ask(page, `${prefix} spending this month`);
      await expect(alert(page)).toContainText(text);
      const retry = alert(page).getByRole('button', { name: 'Try again' });
      if (prefix === '#busy' || prefix === '#timeout') await expect(retry).toBeVisible();
      else await expect(retry).toHaveCount(0);
    });
  }

  test('the bot check that fails, and Try again', async ({ page }, testInfo) => {
    await useWidget(page, false);
    await open(page);
    // A question nobody asked before: a stored answer would come before the bot check.
    await ask(page, `#clarify Uber, from ${address(testInfo)}`);
    await expect(alert(page)).toContainText("The check that you're not a bot didn't pass.");
    // The page keeps the widget it loaded, as it would keep Cloudflare's: now it passes.
    await page.evaluate(widget(true));
    await Promise.all([
      page.waitForResponse((response) => new URL(response.url()).pathname === '/api/ask'),
      alert(page).getByRole('button', { name: 'Try again' }).click(),
    ]);
    await expect(page.getByText('Which merchant did you mean?')).toBeFocused();
  });

  test("the visitor's limit, after ten questions in an hour", async ({ page }, testInfo) => {
    // The limit counts by the UTC hour: all eleven must fall in one.
    test.setTimeout(60_000);
    const toNextHour = 3_600_000 - (Date.now() % 3_600_000);
    if (toNextHour < 20_000) await page.waitForTimeout(toNextHour + 1000);
    await open(page);
    // Questions nobody asked before: stored answers don't count.
    const from = address(testInfo);
    for (let n = 1; n <= 10; n += 1) await ask(page, `#off question ${String(n)} from ${from}`);
    await ask(page, `#off one more from ${from}`);
    await expect(alert(page)).toContainText(
      "You've reached the question limit for now. Examples and filters still work.",
    );
  });

  test('the budget, and a server that fails or can not be reached', async ({ page }) => {
    await open(page);
    const answers: [
      string,
      (route: Parameters<Parameters<Page['route']>[1]>[0]) => Promise<void>,
    ][] = [
      [
        "The demo's AI budget for today is used up.",
        (route) =>
          route.fulfill({ status: 503, json: { error: 'budget_exhausted', period: 'day' } }),
      ],
      [
        "The demo's AI budget for this month is used up.",
        (route) =>
          route.fulfill({ status: 503, json: { error: 'budget_exhausted', period: 'month' } }),
      ],
      [
        'Something went wrong on our side.',
        (route) => route.fulfill({ status: 500, body: 'oops' }),
      ],
      ["Lupa couldn't be reached.", (route) => route.abort('internetdisconnected')],
    ];
    for (const [text, answer] of answers) {
      await page.unroute('**/api/ask');
      await page.route('**/api/ask', answer);
      await box(page).fill('Spending on groceries this month');
      await box(page).press('Enter');
      await expect(alert(page)).toContainText(text);
    }
  });
});

/**
 * By category, a month further back for each attempt: views that no test lets an explanation finish on,
 * so none is stored for them. A stored one would come at once, with no time to stop it.
 */
const neverExplained = ({ retry, repeatEachIndex }: TestInfo): QuerySpec => ({
  ...defaultSpec(TODAY),
  filters: {
    period: { type: 'relative', unit: 'month', offset: -(1 + retry + 2 * repeatEachIndex) },
    direction: 'out',
  },
});

test('Explain streams, Stop stops it, and Try again starts again', async ({ page }, testInfo) => {
  await open(page, `/en?s=${encodeSpec(neverExplained(testInfo))}`);
  const explanation = page.getByRole('status', { name: 'Explanation' });
  const stop = page.getByRole('button', { name: 'Stop', exact: true });

  await page.getByRole('button', { name: 'Explain', exact: true }).click();
  await expect(stop).toBeVisible();
  await stop.click();
  await expect(explanation).toHaveText('Stopped.');

  await page.getByRole('button', { name: 'Try again', exact: true }).click();
  await expect(stop).toBeVisible();
  await stop.click();
  await expect(explanation).toHaveText('Stopped.');
});

test('Explain writes out an explanation whose numbers were checked', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Explain', exact: true }).click();
  await expect(page.getByRole('status', { name: 'Explanation' })).toContainText(
    'Spending by category this month: $',
    { timeout: 20_000 },
  );
  await expect(page.getByRole('button', { name: 'Try again', exact: true })).toBeVisible();
});

test('the keyboard alone asks, chooses and stops an explanation', async ({ page }) => {
  await open(page);
  const mac = /Mac|iPhone|iPad/.test(await page.evaluate(() => navigator.userAgent));
  await page.keyboard.press(`${mac ? 'Meta' : 'Control'}+KeyK`);
  await expect(box(page)).toBeFocused();

  await page.keyboard.type('#clarify Uber');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Which merchant did you mean?')).toBeFocused();
  await page.keyboard.press('Tab');
  const label = await page.evaluate(() => document.activeElement?.textContent ?? '');
  await page.keyboard.press('Enter');
  await expect(sentence(page)).toHaveText(label);

  const explain = page.getByRole('button', { name: 'Explain', exact: true });
  for (let presses = 0; presses < 80; presses += 1) {
    if (await explain.evaluate((element) => element === document.activeElement)) break;
    await page.keyboard.press('Tab');
  }
  await expect(explain).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('status', { name: 'Explanation' })).toHaveText('Stopped.');
});

test.describe('in Spanish', () => {
  test.use({ allowedConsoleErrors: [UNRECORDED_EXAMPLE] });

  test('on the Colombian data', async ({ page }) => {
    await open(page, '/es?ds=co');
    const [example] = examples('co', 'es', TODAY);
    if (!example) throw new Error('no example');
    await page
      .getByRole('list', { name: 'Ejemplos' })
      .getByRole('button', { name: example.question })
      .click();
    await expect(sentence(page)).toHaveText(said(example.spec, 'co', 'es'));

    await ask(page, '#clarify DiDi');
    await expect(page.getByText('¿A qué comercio te refieres?')).toBeFocused();
    await ask(page, '#off algo');
    await expect(alert(page)).toHaveText(
      'Solo puedo responder preguntas sobre los movimientos de esta demostración.',
    );
    await page.getByRole('button', { name: 'Explicar', exact: true }).click();
    await expect(page.getByRole('status', { name: 'Explicación' })).toContainText('$', {
      timeout: 20_000,
    });
  });
});
