import { defineConfig, devices } from '@playwright/test';

const PORT = 3100;
const START = `node node_modules/next/dist/bin/next start --port ${String(PORT)}`;

// End-to-end tests (plan 10.1): the production build, the fake AI, a fixed date and a database of
// their own (scripts/with-test-db.ts). Run `pnpm build` first. Visual tests have their own config (playwright.visual.config.ts).
export default defineConfig({
  testDir: 'e2e',
  testIgnore: ['visual/**'],
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  // Plan 15: one retry, with a trace, so a flaky failure is visible but doesn't block.
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : [['list']],
  use: {
    baseURL: `http://localhost:${String(PORT)}`,
    trace: 'on-first-retry',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
    { name: 'pixel-7', use: { ...devices['Pixel 7'] } },
    { name: 'iphone-15', use: { ...devices['iPhone 15'] } },
  ],
  webServer: {
    // Inside Playwright's image there is no Docker, so the database is already there (scripts/playwright-in-image.ts).
    command: process.env.LUPA_PLAYWRIGHT_IMAGE ? START : `node scripts/with-test-db.ts ${START}`,
    url: `http://localhost:${String(PORT)}/en`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    env: {
      AI_IMPL: 'fake',
      // The ask interface on, under the fake (e2e/ask.spec.ts). The budget is high enough that tests
      // running side by side never use it up, and the fake writes slowly enough for Stop to be pressed.
      AI_ENABLED: 'true',
      AI_BUDGET_DAILY_USD: '100',
      AI_BUDGET_MONTHLY_USD: '1000',
      AI_FAKE_WORD_MS: '500',
      LUPA_TODAY: '2026-11-18',
      LUPA_ALLOW_TODAY_OVERRIDE: '1',
      NEXT_TELEMETRY_DISABLED: '1',
    },
  },
});
