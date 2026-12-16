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
  unit runs to its end. A span running past the current unit throws (validateSpec rejects it
  first). `last_n_days` ends today; an open `range` ends today, or on its first day if that is in
  the future.
- **"In August" and "since August"** are built by `monthPeriod(month, ctx, mode)` as `range`
  periods over the most recent August that has started. "In" always closes at the month's end, so
  a saved or shared spec keeps meaning that month even after it ends; "since" is open, ending
  today.
- **Compare alignment** (`alignComparison`) works on days with data, which run through
  yesterday. A period that contains today is in progress: it is cut back to yesterday, and the
  other period, if longer, is shortened to the same stretch, on the calendar when both start on a
  1st (same months, same day of the month, so a leap year doesn't shift it) and by day count
  otherwise. On 14 December, "this month vs last month" compares 1–13 December with
  1–13 November; on 1 December neither has data yet, so both are empty. Either side can be the
  one in progress, a current month written as a range counts too, and `inProgress` tells the
  interface to show both ranges. Plan 5 states the rule for "to date" periods; this applies it to
  any period that contains today, which keeps its intent (plan 0.1).
- The date helpers moved from `src/data/generator/` to `src/core/dates.ts`, since core uses them.

### As built (M1.6)

- **Files:** `src/core/query.ts` (shared definitions), `compile.ts` (SQL), `engine.ts` (in memory)
  and `src/db/run-query.ts` (the runner). `queryContext(datasetId, today, locale)` builds what
  both need.
- **What the two share, and what they don't:** they share definitions (the days a query covers,
  when transfers count, amount bounds, how a metric is read from an aggregate). Filtering,
  grouping, ranking and bucketing are written twice, or the property test would compare code with
  itself.
- **The test** (`compile.int.test.ts`) runs 800 random specs, 400 per dataset, plus a fixed sweep
  of every view, metric, order and language, and hand-made rows with written-out answers. Random
  specs draw on real merchants, amounts and descriptors, because most specs must match something:
  the test fails if half of them match nothing. Planting a dozen bugs in the SQL, one at a time,
  confirmed that the tests catch each one.
- **One statement per query.** Every view is a single `SELECT`; `decode` reads its rows into the
  shape `execute` returns. Results hold keys and minor units only; M1.7 adds labels, shares and
  stat tiles.
- **Days:** every query is cut to the window of days with data. `truncated` says when the period
  starts before it: "last year" is only partly covered by a 548-day window, so a year-over-year
  comparison must say so.
- **Transfers** are left out unless the spec asks for them: with `includeTransfers`, or by naming
  them as a kind, a category or a merchant that only has transfers. Otherwise choosing the
  Transfers category would always show nothing.
- **Measures:** averages round to a whole minor unit, so both sides rank ties the same way. With no
  transactions, the sum and the count are 0, but there is no average or maximum (null).
- **Groups:** largest first, 10 by default, then one "Other" group measured over its own
  transactions. An unlimited weekday breakdown keeps the dataset's week order, and grouped
  comparisons rank by absolute change (plan 7.12). Ties go by key.
- **Order by name:** Postgres and JavaScript sort accents differently, so merchants store a folded
  `sort_name` (migration 0004, filled by the seed), compared by code point. Category and account
  names are few, so their order goes in as a parameter.
- **Text search** folds case and accents in the searched text only: descriptors are ASCII, which a
  catalog test checks.

### As built (M1.7)

- **Files:** `src/core/result.ts` (`buildResult`: names, shares, changes), `facts.ts`
  (`buildFacts`), `numbers.ts` (the backstop check) and `format.ts` (all `Intl` formatting).
- **Stat tiles** come from a second statement, `compileStats(filters, ctx)`, so every view has
  them. `executeStats` is its in-memory twin and is checked against it in the same property test.
  The previous period is the one just before a relative period, as long as it, aligned the way a
  comparison is. It is left out when part of either side has no data: a change against half a
  period would mislead. A range, or no period, has none.
- **Shares** exist only for sums and counts, since averages and maxima aren't parts of a whole.
  They are of all matches, so with "Other" they add up to 1.
- **Trends** mark the buckets the period only partly covers. The average is over whole buckets, or
  over all of them when none is whole; for averages and maxima it is an average of averages, so it
  is no main number. A partial bucket can be the highest, never the lowest, and
  the facts name a lowest only among two or more whole buckets.
- **Changes** have no ratio when the previous value is 0, and none at all when a side has no value.
  In a comparison, a side whose days have no data has no value (the engines' 0 would read as a
  100% rise or fall), and the comparison is `partial`.
- **Tiles in a comparison** cover the whole period, while the comparison may be cut shorter to match
  the other side, so the tiles carry their own `days`.
- **Facts** hold every number Explain may use as ready-made strings; the limits and amounts in the
  question are included, so restating it verifies. `phrases` lists wording that may hold digits
  without being a result ("7-Eleven", "Dec 6 – 12"). `notes` say what would otherwise be misread:
  data that starts late, periods still in progress, buckets cut short, no data. What could be
  misread stays out: a direction with nothing in it (for refunds, "Money out: $0.00"), and in a
  comparison the tiles' own previous period, which isn't the one compared; with no data, every 0.
  Labels follow the metric, so an average is never called a total, and name the period compared
  ("Groceries, last month"). Snapshots hold whole examples, to be read as the model reads them. They live in code, in both languages, like the
  phrases of `describeSpec` (ADR 0002).
- **The number check is strict:** it reads digits and number words in the reader's language and
  matches each to a fact of the same kind, so "13 transactions" doesn't pass because a period ends
  on the 13th. Amounts need their currency, separators must be the locale's, and an explicit sign
  must be right. Lengths match with their unit, and days must be the ends of a period or named in
  the answer. "Twice", "a fifth" and the like never pass. A correct sentence it can't read is
  hidden too, which costs less than a wrong number shown.
- **What it can't catch:** it checks numbers, not claims. A right number on the wrong merchant, or
  "more" for "less", passes; so do "one" and "un", which are usually articles. The Explain evals
  have to cover those (plan 9).
- **Formatting:** snapshot tests pin the output, so an ICU update can't change it unnoticed. Two
  `es-CO` defaults are overridden: medium dates are all digits, and compact amounts mix "1 K" with
  "12 k".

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
