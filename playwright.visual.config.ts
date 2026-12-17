import { defineConfig, devices } from '@playwright/test';

const PORT = 3101;

// Visual tests (plan 10.1). They run only inside the official Playwright image, through
// `pnpm test:visual`, so baselines are identical locally and in CI. Run `pnpm build` first.
export default defineConfig({
  testDir: 'e2e/visual',
  snapshotPathTemplate: '{testDir}/baselines/{projectName}/{arg}{ext}',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : [['list']],
  expect: {
    // The image draws the same pixels every time, so any difference is a change of ours. `threshold` is
    // for each pixel's colour; its default would let a surface change by 50 shades of gray. Only pixels
    // that smooth an edge are left out.
    toHaveScreenshot: { maxDiffPixels: 0, threshold: 0, animations: 'disabled', caret: 'hide' },
  },
  use: {
    baseURL: `http://localhost:${String(PORT)}`,
  },
  projects: [
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } },
    },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
  webServer: {
    // No pnpm inside the image: start the built app with Node directly.
    command: `node node_modules/next/dist/bin/next start --port ${String(PORT)}`,
    url: `http://localhost:${String(PORT)}/en`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      AI_IMPL: 'fake',
      LUPA_TODAY: '2026-11-18',
      LUPA_ALLOW_TODAY_OVERRIDE: '1',
      NEXT_TELEMETRY_DISABLED: '1',
    },
  },
});
