# ADR 0008: Layered abuse and cost controls for live AI calls

- **Status:** Accepted
- **Date:** 2026-12-13
- **Plan:** sections 3 (Bot check, Limits, API keys, Observability), 7.8, 10.4, 10.5, 11.2

## Context

The demo is public and anonymous, and live AI calls cost money. Claude API spend in production
must stay at or under USD 5 a month (plan 2), without breaking the demo for visitors.

## Decision

The `/api/ask` and `/api/explain` routes run a fixed guard pipeline (plan 7.8): kill switch
(`AI_ENABLED`), recorded examples, a 24-hour cache, Cloudflare Turnstile, per-IP and global rate
limits, then a budget reservation, the call, validation, and settlement at the real cost.

- **Turnstile** in managed mode on live AI calls only, rendered with the
  `interaction-only` appearance so it stays invisible unless a challenge is needed. Examples and
  filters never need it.
- **Rate limits** keyed by a daily-rotating HMAC of the IP: 10 an hour and 30 a day per IP for
  ask, 20 and 60 for explain, 400 live questions a day overall.
- **Budget ledger** in Postgres: reserve USD 0.03 (ask) or 0.02 (explain) against daily (0.50)
  and monthly (5.00) rows with `SELECT … FOR UPDATE`, then settle at the real cost from the
  trace and the pricing table.
- **Separate Anthropic Console workspaces:** `lupa-prod` (USD 5/month limit) for production,
  `lupa-dev` (USD 25/month) for local work, previews and evals, so a runaway eval can't spend the
  demo's money.
- **Observability:** every AI request is logged to `ai_requests` (kept 30 days), feeding /stats.

## How it works (M3.2)

The rules are in `src/server/` and their SQL in `src/db/`. The next section has the routes that call them.

- **Kill switch:** no AI call unless `AI_ENABLED` is exactly `true`, also for the fake.
- **Bot check:** a missing secret, a test key in production, or an outage at Cloudflare all count as a
  failed check. The examples, the cache and the filters don't need it, so they keep working. Outside
  production, Cloudflare's test secrets are answered without asking Cloudflare, the way its documentation
  says they answer (the always-pass one takes only the dummy token that test sitekeys give), so local runs and tests never call it (plan 10.1; M3.5).
- **Who a visitor is:** an IPv4 address, or the first 64 bits of an IPv6 one, because a single
  connection gets every address that shares them. Requests without an address share one limit. The hash
  uses a key made from `IP_HASH_SECRET` and the UTC date; on Vercel, a secret that is missing or
  shorter than 32 characters is an error.
- **Limits:** the hour, the day and everyone's day are counted in one transaction, and a refused request
  isn't counted in any of them. The 400 a day are for questions only: the budget already bounds
  explanations.
- **Budget:** days and months are UTC's. Both rows are locked, always the month first, so that two requests
  can't each take the last cents or wait for each other. A reservation is settled in the day it was
  made.
- **Reservations left behind:** a request that dies before it settles keeps its money reserved. The daily
  cron counts what is still reserved on past days as spent, since nobody knows what it cost.
- **Prices** are in `src/core/pricing.ts`, checked against
  [Anthropic's page](https://platform.claude.com/docs/en/about-claude/pricing) on 2026-12-17. The plan's
  starting values were right, but Haiku 5.5 has a second price: a request whose prompt is over 100,000
  tokens, cached ones included, costs five times as much. A model that isn't in the table is charged at
  the highest rates on the page.
- **Cache and recordings** are checked again when they are read, since the catalog may have changed. Only
  an explanation whose numbers were verified is kept.
- **Recorded examples** are in `data/examples/recordings.json`, written by
  `pnpm examples:record --real`. It records an answer only if it shows the same as the query the example
  should become, that day and on two later ones. A recording is no longer used once its example means
  something else: "since August" changes every August.

## How the routes use them (M3.3)

`src/server/ask.ts` and `explain.ts` run the steps of plan 7.8 in order. `live-call.ts` has what they share.

- **What a failed call costs:** an `AiError` can carry a `trace` of what was used before it failed, which plan
  7.9 doesn't have. The budget counts that. Without a trace nobody knows, so it counts everything set
  aside: USD 0.03 or 0.02. An answer that can't be used is charged like any other.
- **When the visitor leaves,** the module's signal fires. It has two seconds to stop and say what it used, as
  the contract tests ask; then the route stops waiting, even if words keep coming. The same goes for a call
  that runs out of time.
- **On Vercel,** a route hears that its visitor left only with `supportsCancellation` in `vercel.json`, and then
  [the function is ended](https://vercel.com/docs/functions/functions-api-reference). What must still
  happen, above all settling the budget, is handed to Next.js's `after`. If even that is cut off, the
  reservation stays, and the cron counts it as spent. Both routes may run for 60 seconds, also set there.
- **What is kept in `ai_requests`:** every request that got past the limits. Anyone can send as many of the others
  as they like, and must not fill the table. So one that the bot check or a limit turned away only gets a
  line in the log, and recorded and cached answers get a row up to 60 times an hour for one visitor and
  5,000 times a day for everyone. Past that, /stats counts too few of them.
- **Explain runs the query before the guards,** since its cache key contains the facts. That costs no more than
  `/api/query`, which is open to everyone.
- **`meta`** describes the answer, also when it was recorded or cached: the tokens and the cost are what it took
  when it was made. `ai_requests` counts them once, for the live call.

## What /stats counts (M5.1)

- **30 UTC days, today included.** The retention deletes rows older than 30 times 24 hours, so each of those days
  is still whole.
- **The app's clock decides which 30 days,** and not the real time, which the limits, the budget and the rows go by.
  In production the two are the same. In the end-to-end tests the date is fixed, and
  `scripts/with-test-db.ts` puts made-up usage before it, so the page always looks the same.
- **Kept for 5 minutes in each instance,** in memory. Next.js's `unstable_cache` was the alternative: its entries
  outlive a deployment, so a new version could be handed the old one's shape.

## Consequences

- When a limit or the budget is reached, the interface says so with fixed messages, and the
  examples and filters keep working (plan 4.6).
- Recorded examples cover the first minute of most visits at no cost.
- Errors are never cached, so a transient failure doesn't stick.
- A call can cost more than it reserved. The ledger then counts the real cost and refuses the next one, so
  the calls under way at that moment can take the total a little over the cap. The spend limit in the
  Anthropic Console is the last line.
- A trace doesn't tell 1-hour cache writes from 5-minute ones, and they are priced as the latter. A
  module that uses 1-hour caching would need the contract to say so.

## Alternatives considered

- **No bot check, limits only:** IP rotation would drain the budget.
- **A third-party rate-limit service (Upstash and similar):** another account and secret, for
  traffic Postgres handles easily.
