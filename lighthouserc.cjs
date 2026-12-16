// Lighthouse CI (plan 10.3): mobile lab scores on the production build. Run `pnpm build` first.
// Uses Playwright's Chromium, which CI and this machine already have.
const { chromium } = require('playwright');

const PORT = 3102;
const origin = `http://localhost:${PORT}`;

const median = (minScore) => ['error', { minScore, aggregationMethod: 'median' }];

module.exports = {
  ci: {
    collect: {
      startServerCommand: `AI_IMPL=fake LUPA_TODAY=2026-11-18 NEXT_TELEMETRY_DISABLED=1 node scripts/with-test-db.ts node node_modules/next/dist/bin/next start --port ${PORT}`,
      // Starting the database comes first.
      startServerReadyTimeout: 60_000,
      startServerReadyPattern: 'Ready in',
      url: [
        `${origin}/en`,
        `${origin}/es`,
        `${origin}/en/evals`,
        `${origin}/en/stats`,
        `${origin}/en/about`,
        `${origin}/en/accessibility`,
      ],
      numberOfRuns: 3,
      chromePath: chromium.executablePath(),
      settings: { chromeFlags: '--headless=new --no-sandbox' },
    },
    assert: {
      assertions: {
        'categories:performance': median(0.9),
        'categories:accessibility': median(1),
        'categories:best-practices': median(0.95),
        'categories:seo': median(0.9),
      },
    },
    // Reports stay on disk (CI uploads them as an artifact); nothing goes to public storage.
    upload: { target: 'filesystem', outputDir: '.lighthouseci/reports' },
  },
};
