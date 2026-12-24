/**
 * `pnpm readme:media`: takes the README's pictures, docs/media/. Run `pnpm build` first. It needs Docker, for a
 * database of its own (scripts/with-test-db.ts), and ffmpeg, which puts the GIF together.
 *
 * On its own it films the build in demo mode, where the scripted stand-in answers, and the page says so.
 *
 * `pnpm readme:media --url https://lupa.superseb.xyz` films that site instead. There the examples are recorded
 * answers, but the question that needs a choice and the explanation ask the real AI and cost a few cents, so
 * that one is the maintainer's to run (plan 0.2 rule 2). It opens a window, because Cloudflare may ask for a click
 * before a live answer: the film waits for it, and leaves it out.
 */
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import { chromium, type Browser, type Locator, type Page } from '@playwright/test';

import { encodeSpec } from '../src/core/encode.ts';
import type { QuerySpec } from '../src/core/spec.ts';

const { values } = parseArgs({
  // pnpm passes a "--" along when there is one.
  args: process.argv.slice(2).filter((arg) => arg !== '--'),
  options: { url: { type: 'string' } },
});
const PORT = 3102;
const isDemo = values.url === undefined;
const site = values.url ?? `http://localhost:${String(PORT)}`;
const OUT = join(import.meta.dirname, '..', 'docs', 'media');

/** The two examples in the film: one clicked, one typed. Both are among the recorded ones. */
const CLICKED = 'How much do I spend on coffee each month?';
const TYPED = 'Uber rides over $20 since August';
/**
 * A question that could mean two merchants. The rules make Uber the rides, so the real AI is asked about a name
 * that three merchants share (evals/cases/dev/parse-en-us.yaml). The stand-in knows only one choice, between
 * Uber and Uber Eats, and gives it when asked by its prefix, which stays out of the picture.
 */
const UNCLEAR = isDemo ? 'How much have I spent on Uber?' : "How much have I spent at Rosa's?";

const SIZE = { width: 1000, height: 720 };

/** Cloudflare's check needs a person, who needs a moment. */
const PATIENCE_MS = isDemo ? 30_000 : 180_000;

/** Cloudflare's widget, as in e2e/ask.spec.ts: the demo reaches nothing outside this machine. */
const WIDGET = `window.turnstile = {
  render: (_, options) => {
    setTimeout(() => options.callback('XXXX.DUMMY.TOKEN.XXXX'));
    return 'widget';
  },
  remove: () => undefined,
};`;

async function prepare(page: Page): Promise<void> {
  if (!isDemo) return;
  await page.route('https://challenges.cloudflare.com/**', (route) =>
    route.fulfill({ contentType: 'text/javascript', body: WIDGET }),
  );
  await page.route('**/api/ask', (route) => {
    const body = route.request().postDataJSON() as { question: string };
    const question = body.question === UNCLEAR ? `#clarify ${UNCLEAR}` : body.question;
    return route.continue({ postData: { ...body, question } });
  });
}

/** The parts of a view load one after the other. Every "Loading…" has to be gone (e2e/visual/compare.ts). */
async function everythingIsThere(page: Page): Promise<void> {
  await page.waitForLoadState('networkidle');
  await page.waitForFunction(() => !/Loading…|Cargando…/.test(document.body.innerText));
}

/** Explain is drawn only once the page takes questions (e2e/ask.spec.ts). */
async function open(page: Page, path: string): Promise<void> {
  await page.goto(`${site}${path}`);
  await page.getByRole('button', { name: /^(Explain|Explicar)$/ }).waitFor();
  await everythingIsThere(page);
  await page.evaluate(() => document.fonts.ready);
}

/** The still pictures: both themes and both languages, each with the data that its language opens with. */
async function takeStills(browser: Browser): Promise<void> {
  const year = { type: 'relative', unit: 'year', offset: 0, toDate: true } as const;
  const months: QuerySpec = {
    v: 1,
    filters: { period: year, direction: 'out' },
    view: { kind: 'trend', metric: 'sum', bucket: 'month' },
  };
  const stills = [
    { name: 'explorer-en-light', path: '/en?ds=us', colorScheme: 'light' },
    { name: 'explorer-es-dark', path: `/es?ds=co&s=${encodeSpec(months)}`, colorScheme: 'dark' },
  ] as const;
  await Promise.all(
    stills.map(async ({ name, path, colorScheme }) => {
      const context = await browser.newContext({
        viewport: { width: 1100, height: 1340 },
        deviceScaleFactor: 2,
        reducedMotion: 'reduce',
        colorScheme,
      });
      const page = await context.newPage();
      await prepare(page);
      await open(page, path);
      // Down to the chart, whose length depends on the data.
      const chart = await page.getByRole('main').getByRole('figure').boundingBox();
      if (!chart) throw new Error(`${name} has no chart.`);
      await page.setViewportSize({ width: 1100, height: Math.ceil(chart.y + chart.height) + 16 });
      await page.screenshot({ path: join(OUT, `${name}.png`), animations: 'disabled' });
      await context.close();
    }),
  );
}

/** The film, as pictures that each stay for a while. Nobody waits for a page to load in it. */
async function film(browser: Browser, frames: string): Promise<string> {
  const context = await browser.newContext({
    viewport: SIZE,
    colorScheme: 'light',
    reducedMotion: 'reduce',
  });
  context.setDefaultTimeout(PATIENCE_MS);
  const page = await context.newPage();
  await prepare(page);

  const shots: { file: string; seconds: number }[] = [];
  const shot = async (seconds: number) => {
    const file = join(frames, `${String(shots.length).padStart(4, '0')}.png`);
    await page.screenshot({ path: file });
    shots.push({ file, seconds });
  };
  const scrollTo = async (y: number) => {
    const from = await page.evaluate(() => window.scrollY);
    for (const part of [0.3, 0.75, 1]) {
      await page.evaluate(
        (top) => {
          window.scrollTo(0, top);
        },
        from + (y - from) * part,
      );
      await shot(0.05);
    }
  };
  const box = page.getByRole('textbox', { name: 'Ask about your spending' });
  /** Where something is on the page, whatever part of it is showing. */
  const placeOf = async (what: Locator) => {
    const place = await what.boundingBox();
    if (!place) throw new Error('Something to film is not on the page.');
    const top = place.y + (await page.evaluate(() => window.scrollY));
    return { top, bottom: top + place.height };
  };
  const sentence = page.getByRole('region', { name: 'Results' }).getByRole('heading', { level: 2 });
  /** Does what changes the view, and shows the new one, with the filters it set at the top of the picture. */
  const showAnswer = async (act: () => Promise<void>, seconds: number) => {
    const before = await sentence.textContent();
    await act();
    await sentence.filter({ hasNotText: before ?? '' }).waitFor();
    await everythingIsThere(page);
    await scrollTo((await placeOf(page.getByText('Period', { exact: true }).first())).top - 16);
    await shot(seconds);
  };
  const type = async (question: string) => {
    await scrollTo(0);
    await box.fill('');
    for (let end = 3; end < question.length + 3; end += 3) {
      await box.fill(question.slice(0, end));
      await shot(0.07);
    }
    await shot(0.5);
  };

  await open(page, '/en?ds=us');
  await shot(1.5);

  const example = page
    .getByRole('list', { name: 'Examples' })
    .getByRole('button', { name: CLICKED });
  await example.hover();
  await shot(0.6);
  await showAnswer(() => example.click(), 2.5);

  const explain = page.getByRole('button', { name: 'Explain', exact: true });
  await scrollTo((await placeOf(explain)).bottom - SIZE.height + 90);
  await explain.hover();
  await shot(0.6);
  await explain.click();
  const again = page.getByRole('button', { name: 'Try again', exact: true });
  const botCheck = page.getByText('Cloudflare needs you to confirm');
  const deadline = Date.now() + PATIENCE_MS;
  while (Date.now() < deadline && !(await again.isVisible())) {
    if (!(await botCheck.isVisible())) await shot(0.12);
    await page.waitForTimeout(100);
  }
  await again.waitFor();
  // The button says the same after a failure, which leaves this place empty, or with only a notice.
  const explanation = await page.getByRole('status', { name: 'Explanation' }).innerText();
  const isNotice = explanation.startsWith('Stopped') || explanation.includes("isn't shown");
  if (explanation === '' || isNotice) {
    throw new Error(`There is no explanation to film: ${explanation || 'it failed'}.`);
  }
  await shot(3.5);

  await type(TYPED);
  await showAnswer(() => box.press('Enter'), 3);

  await type(UNCLEAR);
  await box.press('Enter');
  await page.getByText('Which merchant did you mean?').waitFor();
  await shot(2);
  // The choices come before the examples, one of which is about Uber too.
  const option = page
    .getByRole('main')
    .getByRole('button', { name: isDemo ? /Uber/ : /Rosa/ })
    .first();
  await option.hover();
  await shot(0.6);
  await showAnswer(() => option.click(), 3.5);
  await context.close();

  const list = join(frames, 'frames.txt');
  const last = shots.at(-1);
  if (!last) throw new Error('Nothing was filmed.');
  // ffmpeg ignores how long the last picture stays, unless it is named twice.
  const lines = [...shots, last].map(
    ({ file, seconds }) => `file '${file}'\nduration ${String(seconds)}`,
  );
  writeFileSync(list, `ffconcat version 1.0\n${lines.join('\n')}\n`);
  return list;
}

function makeGif(list: string, to: string): void {
  const filter =
    'split[a][b];[a]palettegen=max_colors=96:stats_mode=diff[p];[b][p]paletteuse=dither=none:diff_mode=rectangle';
  const { status, error } = spawnSync(
    'ffmpeg',
    [
      '-y',
      '-v',
      'error',
      '-safe',
      '0',
      '-f',
      'concat',
      '-i',
      list,
      '-vsync',
      'vfr',
      '-lavfi',
      filter,
      to,
    ],
    { stdio: 'inherit' },
  );
  if (error) throw new Error('ffmpeg is needed to make the GIF.', { cause: error });
  if (status !== 0) throw new Error(`ffmpeg failed with ${String(status)}.`);
}

/** The build, in demo mode, on the database that scripts/with-test-db.ts made. */
async function startDemo(): Promise<() => void> {
  if (!process.env.DATABASE_URL) throw new Error('Run this as `pnpm readme:media`.');
  const server = spawn(
    process.execPath,
    ['node_modules/next/dist/bin/next', 'start', '--port', String(PORT)],
    {
      stdio: ['ignore', 'ignore', 'inherit'],
      env: {
        ...process.env,
        AI_IMPL: 'fake',
        AI_ENABLED: 'true',
        AI_FAKE_WORD_MS: '150',
        NEXT_TELEMETRY_DISABLED: '1',
      },
    },
  );
  const stop = () => {
    server.kill();
  };
  for (let tries = 0; tries < 120; tries += 1) {
    if (server.exitCode !== null) break;
    const isUp = await fetch(`${site}/en`).then(
      ({ ok }) => ok,
      () => false,
    );
    if (isUp) return stop;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  stop();
  throw new Error(`The app didn't start on port ${String(PORT)}. Run \`pnpm build\` first.`);
}

const stop = isDemo ? await startDemo() : () => undefined;
const frames = mkdtempSync(join(tmpdir(), 'lupa-film-'));
try {
  mkdirSync(OUT, { recursive: true });
  // Without it, letters stand at whole pixels, unevenly.
  const browser = await chromium.launch({
    headless: isDemo,
    args: ['--font-render-hinting=none'],
  });
  try {
    const [list] = await Promise.all([film(browser, frames), takeStills(browser)]);
    makeGif(list, join(OUT, 'demo.gif'));
  } finally {
    await browser.close();
  }
  console.log(`✓ The pictures are in docs/media/, ${isDemo ? 'in demo mode' : `of ${site}`}.`);
} finally {
  stop();
  rmSync(frames, { recursive: true, force: true });
}
