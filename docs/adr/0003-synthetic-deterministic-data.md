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

### As built (M1.2)

- **Where:** `src/data/generator/` (random source, profiles, `generateDay`; the date helpers
  moved to `src/core/dates.ts` in M1.5) and
  `src/data/catalog/long-tail.ts`. Each dataset's profile (`profiles.ts`) holds its pay, rent,
  bills, everyday rates and events; the catalog's typical amounts fill in the rest.
- **Random source:** FNV-1a and murmur3's finalizer over the stream's name, then a counter-based
  draw (`draw32(seed, n)`), so the n-th value of a stream depends only on (dataset, date,
  purpose) and n.
- **Base and derived rows:** a day's base rows (pay, bills, events, everyday spending, duplicated
  charges) depend on nothing else, so their ids are stable. The card payment and refunds come
  after them; they recompute earlier days' base rows, never derived rows, so nothing recurses.
  Results are memoized, and a test checks that cold, warm and in-range results agree.
- **Ids** number the day's rows from 01, zero-padded: `txn_us_20261213_07`.
- **Transfers have two legs,** both kind `transfer`: the savings transfer on the 16th
  (checking out, savings in) and the card payment on the 20th (checking out, card in). The
  payment equals the previous calendar month's net card activity: purchases, fees and refunds,
  not payments. The card is paid in full, so no interest is charged.
- **Refunds** keep the purchase's account and merchant, prefix the descriptor ("REFUND",
  "DEVOLUCION"), and use category `refunds` with kind `refund`. Shopping refunds are full 70% of
  the time, otherwise 40–90% of the amount.
- **Events:** the June trip's flights are booked 21–56 days before departure, often in April or
  May; lodging is charged on departure; meals, coffee, drinks (and, in `us`, a surf shop) during
  the trip come from 16 long-tail merchants in the trip city (San Diego, San Andrés) while local
  spending drops. In
  December, shopping categories rise and gifts are bought from the 1st to the 23rd. Each March
  has one electronics purchase between the profile's minimum and maximum.
- **Other recurring rows:** interest on savings at each month's end; in `us`, a checking fee
  some months; in `co`, the card's monthly fee (cuota de manejo) and the 4x1000 tax with the rent.
  Netflix's price rises every 1 February; the catalog's amount is 2026's price.
- **Calibration:** a 548-day window holds about 2,750–3,000 transactions per dataset (the tests
  require 2,500–3,200), and spending stays within 0.85–1.05 of income. Profiles scale everyday
  amounts down from the catalog's typical amounts to get there.
- **Long tail:** 500 merchants per dataset from templates; half the picks in the categories that
  have them. Template counts follow how often each category is picked, so 80–88% of them appear
  in a window (tested: over 75%). Each template shuffles names with its own stream, so editing
  one leaves the others' ids alone. The seed writes them with `long_tail = true`.
- **Versioned output:** `GENERATOR_VERSION` names the generator's output; a test pins a
  fingerprint of three months of both datasets to it. Materialization (M1.3) stores the version
  with each day and rebuilds the window when it changes, because derived rows recompute earlier
  days and must agree with what is stored.

### As built (M1.3)

- **`ensureDays(db, datasetId, clock)`** (`src/data/materialize.ts`) runs in one transaction
  under `pg_advisory_xact_lock(hashtext('lupa:materialize:<dataset>'))`, and reads the clock
  only once it holds the lock, so a caller that waited can't move the window back. The window
  is the 548 days ending yesterday in the dataset's time zone, so it moves at local midnight.
  - If a stored day is later than this caller's window, or was written by a newer
    `generator_version`, it writes nothing: an older deployment must not roll the data back.
  - If a stored day carries an older version (migration 0003 adds the column; 0 marks rows from
    before it existed), every day is deleted and rebuilt.
  - Otherwise it deletes days before the window with their transactions, deletes any rows left
    on missing days, and inserts those days. Counts come from `RETURNING`, not from what was
    generated.
- **Callers:**
  - `scripts/db-deploy.ts` in every Vercel build, after the seed.
  - `GET /api/cron/daily`, behind `Authorization: Bearer $CRON_SECRET`, compared in constant
    time, with secrets under 16 characters treated as missing. Each dataset and retention run
    independently; a failure is logged and makes the answer a 500 that names the step.
  - `ensureDaysThrottled` for /api/query (M1.8): at most every 10 minutes per instance, but at
    once when the window has moved since the last run. Callers that arrive during a run wait
    for it, and a failed run isn't remembered.
- **The cron runs at 06:00 UTC, not plan 11.3's 05:00.** 05:00 UTC is midnight in Bogotá but
  23:00 in Austin from November to March, and Hobby fires anywhere in the hour, so the 05:00 run
  never added Austin's new day in winter. 06:00–06:59 UTC is after local midnight in both time
  zones all year; `test/vercel-cron.test.ts` checks it.
- **Retention**, in the same cron: `ai_requests` older than 30 days, expired `ai_cache` rows,
  and `rate_limits` buckets dated before the day before yesterday (UTC).
- `pnpm db:materialize` runs materialization locally.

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
