# ADR 0001: Framework, toolchain, pinned versions and hosting limits

- **Status:** Accepted
- **Date:** 2026-12-13
- **Plan:** section 3 (Framework, Toolchain, Hosting), 0.5, 13 (M0 step 3), 15 (free-plan limits)

## Context

The plan asks for the latest stable Next.js with React and strict TypeScript, pinned exactly at
M0, on Vercel Hobby with Neon Free, built with a toolchain that leaves the machine's Node 18
alone. It also asks M0 to check the free-plan limits against the providers' pricing pages and
record them here.

## Decision

**Toolchain.** `mise.toml` pins Node 24.24.0, pnpm 12.29.0 and gitleaks 8.30.1; CI installs the
same versions through mise. `package.json` declares `engines.node: 24.x` and
`packageManager: pnpm@12.29.0`. Every dependency is pinned exactly (`saveExact: true` in
`pnpm-workspace.yaml`), and dependency build scripts are off unless listed there.

**Versions pinned at M0** (latest stable on 2026-12-13 unless noted):

| Area               | Packages                                                                                                                                                                                                                          |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| App                | next 16.5.1, react and react-dom 19.3.1, next-intl 4.17.2                                                                                                                                                                         |
| Language           | typescript **6.0.3** (see below), @types/node 24.19.5 (Node 24, not the latest 26.x types)                                                                                                                                        |
| Styles             | tailwindcss, @tailwindcss/turbopack and @tailwindcss/vite 4.3.5                                                                                                                                                                   |
| Lint and format    | eslint **10.17.0**, eslint-config-next 16.5.1, typescript-eslint 8.75.0, eslint-plugin-jsx-a11y 6.10.2, eslint-plugin-react-hooks 7.1.1, prettier 3.10.2, prettier-plugin-tailwindcss 0.8.1                                       |
| Unit and component | vitest 5.1.2 with @vitest/coverage-v8, @vitest/browser and @vitest/browser-playwright 5.1.2, jsdom 31.2.0, Testing Library (react 16.3.3, dom 10.4.2, jest-dom 8.0.0, user-event 14.6.15), vite 8.4.2, @vitejs/plugin-react 6.3.1 |
| Stories            | storybook, @storybook/nextjs-vite, @storybook/addon-a11y and @storybook/addon-vitest 11.0.5                                                                                                                                       |
| Browser tests      | @playwright/test and playwright 1.66.0, @axe-core/playwright 4.14.1, @lhci/cli 0.17.0                                                                                                                                             |
| Integration        | testcontainers and @testcontainers/postgresql 12.2.2, pg 8.23.1, Postgres image 17.12-alpine                                                                                                                                      |
| Mutation           | @stryker-mutator/core, vitest-runner and typescript-checker 10.1.1                                                                                                                                                                |
| Git hooks          | lefthook 2.3.2, @commitlint/cli and config-conventional 21.3.0                                                                                                                                                                    |

Two packages are deliberately not the newest:

- **TypeScript 6.0.3, not 7.0.2.** TypeScript 7 (the native compiler) is `latest`, but
  typescript-eslint 8.75.0 and eslint-config-next 16.5.1 both require `typescript <6.1.0`, and
  the plan needs type-aware typescript-eslint rules. 6.0.3 is the newest version every tool
  supports. Revisit when typescript-eslint supports 7.
- **ESLint 10.17.0 is used even though** eslint-plugin-jsx-a11y 6.10.2, eslint-plugin-react 7.37.5
  and eslint-plugin-import 2.32.0 declare ESLint up to 9. Next.js 16.5's own scaffold ships
  ESLint 10 with these plugins, and we verified the rules run (lint finds real problems and the
  jsx-a11y rules fire). `pnpm-workspace.yaml` records the accepted ranges as `:peer` overrides,
  so `pnpm peers check` stays clean.

**Next.js 16 conventions.** Turbopack builds; `src/proxy.ts` instead of middleware; route types
from `next typegen` (run by `pnpm typecheck`); Cache Components off (ADR 0011). Next.js 16 no
longer prints first-load JS sizes, so `scripts/bundle-budget.ts` measures them from the build.

**pnpm on Vercel.** pnpm 12 is a native binary that the `pnpm` package on npm pulls in as a
platform-specific optional dependency, which Corepack doesn't install. `vercel.json` therefore
installs and runs the exact version through `npx --yes pnpm@12.29.0`; `engines.node` selects
Node 24. The region is `iad1`, next to Neon's us-east-1.

**Hosting as set up on 2026-12-13 (M0 step 10).**

- Vercel project `lupa` in the maintainer's Hobby team, connected to `sjhnandez/lupa` through the
  Vercel GitHub App (selected repositories only), production branch `main`. Node.js pinned to
  24.x in the project settings as well as in `engines`; functions in `iad1`; Fluid compute on.
  Vercel Authentication protects every deployment except custom domains, so previews need a
  Vercel login (plan 11.1).
- Variables from plan 11.2, by environment. Production: `AI_IMPL=real`, `AI_ENABLED=false` (until
  the launch checklist), `AI_MODEL_PARSE` and `AI_MODEL_EXPLAIN` set to `claude-opus-5-5`,
  `AI_BUDGET_MONTHLY_USD=5`, `AI_BUDGET_DAILY_USD=0.50`. Preview: the same AI variables with
  `AI_ENABLED=true`, and Cloudflare's always-pass Turnstile test keys (production gets the real
  widget at M6). `IP_HASH_SECRET` and `CRON_SECRET` are random 32-byte values, different per
  environment, stored as sensitive variables and never printed. `ANTHROPIC_API_KEY` is
  the maintainer's to enter. Since 2026-12-25 the models are DeepSeek's, and the key is `DEEPSEEK_API_KEY`
  ([ADR 0020](0020-deepseek-instead-of-claude.md)).
- Neon through the Vercel Marketplace: store `neon-lupa` in AWS us-east-1 with a database branch
  per preview. It provides `DATABASE_URL` and `DATABASE_URL_UNPOOLED` (plus the same credential as
  `PG*` and `POSTGRES_*`). The integration also enabled Neon Auth, the Data API, an AI gateway
  and object storage; Lupa uses none of them, so their variables were removed from the project
  and Neon Auth and the Data API were switched off in Neon.

- The domain `lupa.superseb.xyz` was added to the project on 2026-12-23 (M6.2). Its DNS record points to the target
  that Vercel gives this project, `cfb00f423aa70f57.vercel-dns-017.com`, and not to the plan's
  `cname.vercel-dns.com` (plan 13), which Vercel still accepts but now ranks second. The Terraform for it is in
  [`infra/cloudflare/`](../../infra/cloudflare/lupa.tf), for the maintainer to apply.

**Local port 3100.** On the development machine, ports 3000 and 3001 belong to other services,
so `pnpm dev`, `pnpm start`, Playwright and Lighthouse use fixed ports from 3100 up instead of
the plan's `localhost:3000` (plan 11.1).

**Hosting limits, checked on 2026-12-13.**

Vercel Hobby (docs updated 2026-09-16 and 2026-11-12): functions run on Fluid compute with a
300 s default and maximum duration and 2 GB / 1 vCPU; 100 deployments a day; 45 minutes per
build; 1 concurrent build; up to 100 cron jobs per project, each at most **once a day** and
fired anywhere within the scheduled hour (±59 min); 1 hour of runtime logs; and each month
100 GB fast data transfer, 1,000,000 CDN requests, 1,000,000 function invocations, 4 CPU-hours
of active CPU, 360 GB-hours of provisioned memory, 50,000 Web Analytics events and 10,000 Speed
Insights events. Going over a Hobby allotment pauses the feature for up to 30 days.

Neon Free: 100 projects; **10 branches per project**; 1 GB storage per project (20 GB in all);
100 CU-hours of compute per project a month; autoscaling up to 2 CU; scale to zero after
**5 minutes**, always on; 5 GB egress per project a month; 6 hours of point-in-time restore.

## Consequences

- The plan's design fits these limits: one daily cron at 05:00 UTC (`maxDuration` 60 s for
  `/api/explain` is well under 300 s), ten preview branches (deleted with their previews), and
  a dataset of a few thousand rows per dataset, far below 1 GB.
- Vercel now calls Cron Jobs a legacy feature to be migrated to "Schedules". They still work on
  Hobby; if the migration becomes mandatory, the daily materialization and retention job moves
  to a Schedule with the same time and the same `CRON_SECRET` check.
- Hobby keeps runtime logs for one hour only, so the `ai_requests` table is the durable record
  of AI usage (plan 10.5); logs are for live debugging.
- Neon's 5-minute scale-to-zero means the first query after a pause is slower (plan 15 accepts
  this; the explorer keeps the previous frame while loading).
- Two majors (TypeScript 7, and the plugins' ESLint 10 support) are waiting upstream.
  Dependabot ignores major updates of `typescript`, `@types/node` (the runtime is Node 24) and
  the Postgres image (Neon runs 17), so those upgrades are made by hand, with a new ADR, once the
  reason for the pin goes away.

## Alternatives considered

- **TypeScript 7 for type-checking and 6 for linting:** two compilers that can disagree, for a
  speed-up this project doesn't need.
- **ESLint 9.39.5:** satisfies every declared peer range, but diverges from Next.js's own
  scaffold and would need a major upgrade soon; ESLint 10 works with the plugins today.
- **Port 3000 with Next.js picking the next free port:** unpredictable URLs for Playwright and
  Lighthouse.
