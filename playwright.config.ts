import { defineConfig, devices } from '@playwright/test';

const PORT = 3100;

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
    command: `node scripts/with-test-db.ts node node_modules/next/dist/bin/next start --port ${String(PORT)}`,
    url: `http://localhost:${String(PORT)}/en`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    env: {
      AI_IMPL: 'fake',
      LUPA_TODAY: '2026-11-18',
      LUPA_ALLOW_TODAY_OVERRIDE: '1',
      NEXT_TELEMETRY_DISABLED: '1',
    },
  },
});
