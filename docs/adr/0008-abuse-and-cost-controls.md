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

## Consequences

- When a limit or the budget is reached, the interface says so with fixed messages, and the
  examples and filters keep working (plan 4.6).
- Recorded examples cover the first minute of most visits at no cost.
- Errors are never cached, so a transient failure doesn't stick.

## Alternatives considered

- **No bot check, limits only:** IP rotation would drain the budget.
- **A third-party rate-limit service (Upstash and similar):** another account and secret, for
  traffic Postgres handles easily.
