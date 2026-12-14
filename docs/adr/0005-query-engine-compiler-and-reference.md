# ADR 0005: A Zod QuerySpec, a SQL compiler and an in-memory reference engine

- **Status:** Accepted
- **Date:** 2026-12-13
- **Plan:** sections 3 (Query engine), 7.3–7.6, 9.3

## Context

The same spec has to run in Postgres for the app, in memory for evals and the fake, and be
provably the same query in both.

## Decision

- `src/core/spec.ts` holds the **Zod schema** for QuerySpec; TypeScript types are inferred from
  it. The filter controls, the URL and the AI all produce this object.
- `compile(spec, ctx)` builds a parameterized Drizzle query: columns come from enum mappings,
  every value from the spec is a bound parameter, `%` and `_` are escaped in `text`, and parent
  categories are expanded from the catalog. It also returns the SQL text and parameters for
  "How this was answered".
- `execute(spec, ctx, rows)` is an in-memory **reference engine** over generated rows, used by
  the property tests, the evals and the fake.
- A **property test** runs at least 500 random specs from a fast-check arbitrary through both
  and requires identical results.

### As built (M1.5)

- **`resolvePeriod(period, ctx)`** (`src/core/period.ts`) returns inclusive local dates. `ctx`
  holds `today`, the dataset's local date passed in by the caller (never the clock), and the week
  start: Sunday for `us`, Monday for `co` (`periodContext(datasetId, today)`).
- **Relative periods** are whole units: `span` units starting `offset` units before the current
  one. Quarters start in January, April, July and October. With `toDate`, a span that reaches the
  current unit ends today, so "last 3 months" includes this month so far; without it, the current
  unit runs to its end. `last_n_days` ends today; an open `range` ends today.
- **"In August" and "since August"** are built by `monthPeriod(month, ctx, mode)` as `range`
  periods over the most recent August that has started. "In" closes at the month's end, or stays
  open (ending today) while it is the current month; "since" always ends today.
- **Compare alignment** (`alignComparison`): when the main period is "to date" (a relative
  period with `toDate` that reaches the current unit), the comparison keeps the same number of
  elapsed days, counted in days rather than calendar dates. On 30 November, "this month vs last
  month" compares 1–30 November with 1–30 October; a comparison that is already shorter, such as
  February on 31 March, stays whole. The result says whether it clipped, so the interface can
  show both ranges.
- The date helpers moved from `src/data/generator/` to `src/core/dates.ts`, since core uses them.

## Consequences

- Evals don't need a database and compare results, not spec text.
- Any divergence between SQL and the reference engine is a failing test, not a silent wrong
  answer.
- Two implementations of the same semantics must evolve together; the property test is what
  keeps them honest.

## Alternatives considered

- **SQL only, with evals against a database:** slower evals and no independent check of the
  compiler.
- **Reference engine only:** wouldn't scale to the app's queries or use Postgres's indexes.
