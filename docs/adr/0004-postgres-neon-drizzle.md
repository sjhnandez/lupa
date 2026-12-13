# ADR 0004: Postgres on Neon with Drizzle, read through a SELECT-only role

- **Status:** Accepted
- **Date:** 2026-12-13
- **Plan:** sections 3 (Database, Read safety), 6.5, 6.6, 11.1

## Context

The data needs SQL aggregation, trigram search over merchant names, a branch per preview
deployment, and a free tier next to the functions in iad1.

## Decision

- **Postgres 17 on Neon**, through the Vercel Marketplace integration, in AWS us-east-1, with a
  database branch per preview. Locally, Postgres 17 in Docker (`docker-compose.yml`); in tests,
  Testcontainers with the same image.
- **Drizzle ORM over node-postgres**, with migrations committed as SQL and kept backward
  compatible (expand, then contract).
- **pg_trgm** on a precomputed, accent-free `search_text` for merchant search.
- **Read safety:** a migration creates `lupa_reader` with SELECT on the five data tables only.
  Every data query runs in a transaction that starts with `SET LOCAL ROLE lupa_reader` and
  `SET LOCAL statement_timeout = '2s'`.

## Consequences

- Even a compiler bug can't write data or run long queries.
- Preview deployments get isolated data; the free plan's 10-branch limit is enough because
  branches are deleted with their previews (ADR 0001).
- The Neon cold start after 5 idle minutes adds up to about a second to the first query.

## Alternatives considered

- **SQLite or an embedded database:** no per-preview branching on Vercel, no trigram index.
- **Prisma:** heavier client and generated engine; Drizzle stays close to the SQL the compiler
  emits and shows in "How this was answered".
- **Supabase:** comparable, but Neon's Vercel integration and branching fit previews better.
