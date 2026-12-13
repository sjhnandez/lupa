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
