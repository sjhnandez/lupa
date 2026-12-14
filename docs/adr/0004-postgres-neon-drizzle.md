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

### As built (M1.1)

- **Packages:** drizzle-orm 0.45.4 and drizzle-kit 0.31.11, over pg 8.23.1. ADR 0001 pinned pg for
  the integration tests; it moves to `dependencies` now, since the app queries through it.
- **Schema** in `src/db/schema.ts`; `pnpm db:generate` writes SQL migrations to
  `src/db/migrations/`, committed. Two are hand-written: `0000_extensions` creates `pg_trgm`
  before the schema's trigram index, and `0002_reader_role` creates `lupa_reader` (idempotently,
  since Neon preview branches start as copies) and grants it to `CURRENT_USER`, the owner role in
  the connection string. Integration tests run the migrations as a non-superuser owner with
  CREATEROLE, as on Neon.
- **Fixed value sets** (account kind, category flow, transaction kind, request source) are
  Postgres enums.
- **`transactions.ref_txn_id` is not a foreign key:** materialization drops days that leave the
  548-day window, and a refunded purchase can leave before its refund.
- **Scripts:** `pnpm db:migrate` (unpooled connection) and `pnpm db:seed` (idempotent upsert of the
  catalog in `src/data/catalog/`). Locally they load `.env.local` if it exists and otherwise use
  the Docker database; on Vercel, `vercel-build` runs both before `next build`, so production
  migrates on merge and each preview migrates its own Neon branch.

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
