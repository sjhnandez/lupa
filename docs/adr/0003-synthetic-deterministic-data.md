# ADR 0003: Synthetic data from a pure generator, in a rolling window

- **Status:** Accepted
- **Date:** 2026-12-13
- **Plan:** sections 3 (Product, Data), 6.1–6.4, 6.6

## Context

A public demo can't use real bank data, and tests and evals need the same data every time.
The data must also look current to a visitor ("this month" should mean something).

## Decision

- Two datasets: **Austin · USD** (`us`) and **Barranquilla · COP** (`co`), with their own time
  zones, week starts, accounts, pay, rent and about 150 named merchants plus about 500 generated
  long-tail merchants each.
- Transactions come from `generateDay(datasetId, date)`, a pure function whose randomness is a
  counter-based PRNG seeded by a hash of (dataset, date, stream). The same inputs always give
  the same rows, whatever window is being built.
- The database holds a rolling window of 548 days ending yesterday, materialized on demand and
  by the daily cron, idempotently, under an advisory lock.
- Generator invariants (determinism, references, signs, refunds, card payments, daily counts)
  are tested.

## Consequences

- Tests, evals and examples can fix a `today` and get identical data anywhere, without a
  database (the reference engine runs over generated rows).
- The second dataset exercises Spanish, Colombian number formats ("20 mil", "1.200.000") and a
  Monday week start.
- Real merchant names make the data feel real; the footer and About page disclaim any
  affiliation, and accounts carry no bank name.

## Alternatives considered

- **A fixed CSV snapshot:** goes stale, and "this month" would be empty.
- **Random data per deploy:** breaks reproducible tests and evals.
- **A public dataset:** none has realistic per-person spending in two currencies.
