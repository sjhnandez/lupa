# ADR 0017: The explorer's first-load JavaScript budget is 175 KB

- **Status:** Accepted
- **Date:** 2026-12-22
- **Plan:** departs from 10.3 ("First-load JavaScript, explorer: ≤ 170 KB gzipped"); follows 4.2,
  4.5 and 7.11 (the ask bar)

## Context

Plan 10.3 sets the explorer's first-load JavaScript at 170 KB gzipped, which `pnpm bundle:check`
measures on the production build. At the end of M2 the page was at 168.9 KB (ADR 0006), and main
measured 169.3 KB on 2026-12-22.

M3.4 (#22) adds the ask bar. Plan 4.2 puts it above the results when the page opens, with six
example questions, and 7.11 has Ctrl K focus it, so it has to work as soon as the page does. With it
the check failed:

```
✗ /en: 171.8 KB gzipped in 10 scripts (budget 170 KB)
```

Everything that isn't needed before a question was already moved out of the first load. The code
that calls the routes, Cloudflare's script, the notices, the Explain panel, "How this was
answered", and the code that works out which controls the AI set all load when the visitor reaches
for the box. The examples, the demo badge and the "AI is off" note are drawn by the server, and each
example is a submit button of the ask form, so they need no JavaScript of their own. That brought
the page to 171.5 KB. What is left is the question box itself (about 0.9 KB), the hook that asks
(0.5 KB), and the markers on the controls with their accessible description (0.8 KB).

Most of the rest is code we don't write: React DOM, Next.js's runtime and router, next-intl (with
its messages already precompiled), and TanStack Query, which plan 7.11 chooses and which ships its
mutation code even though Lupa has no mutations. Our own code in the first load is about 14 KB.

## Decision

- The budget in `scripts/bundle-budget.ts` is 175 KB gzipped for `/en` and `/es`. Plan 10.3,
  CLAUDE.md and the review checklist say so.
- This is the closest option that keeps 10.3's intent. The page still has a fixed ceiling, close
  to what it weighs (171.5 KB, so 3.5 KB of room), and what visitors feel stays gated just as
  before: Lighthouse on mobile at performance 90 or more, and LCP within 2.5 s.
- Raising the budget again needs another ADR, with a measurement like the one above.

## Consequences

- M3.4 ships the ask bar as the plan describes it, working from the first paint.
- The room left is small on purpose. The pages still to come (`/evals`, `/stats`) are routes of
  their own and don't count against the explorer. Anything new on the explorer that isn't needed
  before the first interaction should load on demand, as the charts and the ask code do.
- Revisit in M5.3, the performance pass. Replacing TanStack Query with a small fetch hook would
  save several KB, but it is a plan 7.11 choice and the explorer's loading behaviour depends on it.

## Alternatives considered

- **Keep 170 KB and cut the ask bar's markers or the Ctrl K shortcut:** both are acceptance
  criteria of #22 and of plan 4.5 and 7.11.
- **Load the ask bar after hydration (lazy, server-rendered):** it would pass the check, but the
  same bytes would still load at once, so the number would hide what the page costs.
- **Draw the whole form on the server and attach its behaviour by hand:** it would save about
  0.9 KB by driving the DOM outside React, which is fragile for a control that changes state while
  a question is asked.
- **Replace TanStack Query now:** too large for this task, and a change to plan 7.11. Left for M5.3.
- **A budget of 180 KB:** more room than anything planned needs, so it would stop meaning much.

## Reviewed in M5.3 (2026-12-23)

TanStack Query stays. It is 9.8 KB (ADR 0007), about 50 ms on the slow phone connection that Lighthouse imitates, of
the 0.9 s until the largest content shows. The budget there is 2.5 s, and every page scores 100. A fetch hook of our
own would have to do again what the explorer uses: keep the last answer on screen, cancel and retry requests, share
those under way, and know when an answer is old. Those are easy to get subtly wrong, and no visitor would notice
the gain.

If something new doesn't fit in the 2.6 KB that are left, this is the first place to look.
