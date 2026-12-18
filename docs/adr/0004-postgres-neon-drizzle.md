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
  `src/db/migrations/`, committed. `test/migrations.test.ts` regenerates them and fails if the
  schema has changed without a migration. Two are hand-written: `0000_extensions` creates
  `pg_trgm` before the schema's trigram index, and `0002_reader_role` creates `lupa_reader` and
  grants it to `CURRENT_USER`, the owner role in the connection string. Roles belong to the
  cluster, so the create is idempotent, and granting needs ADMIN on the role, which its creator
  holds: one owner role per cluster. The migration also revokes PUBLIC's TEMPORARY privilege on
  the database, so `lupa_reader` can't create temporary tables. Integration tests run the
  migrations as a non-superuser owner with CREATEROLE, as on Neon, and check `lupa_reader`'s
  grants against `DATA_TABLES`.
- **Fixed value sets** (account kind, category flow, transaction kind, request source, week
  start) are Postgres enums.
- **`transactions.ref_txn_id` is not a foreign key:** materialization drops days that leave the
  548-day window, and a refunded purchase can leave before its refund.
- **Scripts:** `pnpm db:migrate` (unpooled connection) and `pnpm db:seed` (idempotent upsert of the
  catalog in `src/data/catalog/`). Locally they load `.env.local` if it exists and otherwise use
  the Docker database. On Vercel, `vercel-build` runs `scripts/db-deploy.ts` before `next build`,
  so production migrates on merge and each preview migrates its own Neon branch. On Vercel each
  kind of connection needs its own variable: migrations never fall back to the pooled URL.
- **Catalog ids are permanent.** The seed only upserts, so a removed or renamed id stays in the
  database until a migration deletes it; names, aliases and categories can change freely.
- **Concurrent builds:** migrations hold a session advisory lock and the seed a transaction one,
  on the same key, so two builds reaching one database take turns.
- **Preview builds can't migrate production.** Neon's docs (December 2026) say a preview branch is
  deleted only with its last deployment, that Vercel keeps recent previews (the latest 20, and
  Hobby keeps them 30 days), and that branch creation fails at the Free plan's 10 branches,
  counting main. They don't say what a deployment gets then, and the project's Preview variables
  point at main. So each production build records its database host in `deploy_target`;
  branches copy that row from main, and a build that isn't production stops before migrating if
  the recorded host is its own. Until the first production build after M1.1 records a host, the
  check has nothing to compare with.
- **What happens at the limit** (seen on 2026-12-16, with nine preview branches and main): the
  deployment fails in the Neon step, before the build, with "Resource provisioning failed". It
  never got main's variables, so the check above is a second line of defence. Deleting the
  preview deployments of merged branches frees their Neon branches. It happened again on
  2026-12-17, after ten pull requests in a day.
- **Previews go when their pull request closes** (`.github/workflows/preview-cleanup.yml`, which
  runs `scripts/preview-cleanup.ts`): merged or not, the branch's preview deployments are removed,
  never a production one and never main's. It runs on `pull_request_target`, so the workflow and
  script that hold the token are main's, never the closed branch's, and a delete that fails
  doesn't stop the others. It needs a Vercel token in the `VERCEL_PREVIEW_CLEANUP_TOKEN` secret,
  stored as an Actions secret and as a Dependabot secret since a run Dependabot starts may get only
  the latter, and the `VERCEL_PROJECT_ID` and `VERCEL_TEAM_ID` variables. Without them it skips
  with a notice, and old previews are deleted by hand.
- **The query runner** (`src/db/run-query.ts`, M1.6) opens a read-only transaction with
  `SET LOCAL ROLE lupa_reader` and `SET LOCAL statement_timeout = '2s'`, then sends the compiled
  query over the extended protocol (`queryMode: 'extended'`), which rejects a second statement.
  `SET LOCAL ROLE` holds only until something changes the role, so a second statement could
  `RESET ROLE`. The role guards against compiler mistakes, not against hostile SQL, which could
  call `set_config('role', …)`; the SQL comes only from the compiler, which emits no role or
  setting functions (a property test checks it). Integration tests show Postgres cancelling a slow
  query, and refusing writes, second statements and the bookkeeping tables.
- **Lost connections:** `createPool` listens for errors on idle connections and on those in use.
  Without both, a connection that Neon drops is an uncaught exception. It waits at most 5 seconds
  for a connection (M1.8); pg's default is to wait forever.

### As built (M1.8): merchant search

- **`findMerchants`** (`src/db/find-merchants.ts`) is one statement, run as `lupa_reader`. It
  serves `/api/merchants` and will be the AI module's tool (M3). Each match says how it matched:
  `exact` (its name or an alias, with the words in any order), `word` (a word of either starts with the query) or `similar` (a
  close spelling). That is also the order. Within `word`, named merchants come before the long
  tail.
- **Close spellings appear only when nothing else matches.** Beside a real match they were noise:
  "apple" also suggested Austin Pets Alive!, through its alias "apa".
- **The score is the trigram similarity to the closest single name or alias,** not to
  `search_text`, which joins them all. Tried on one typo in every catalog name (about 5,200:
  a letter dropped, swapped, replaced or doubled), it put the right merchant first 99.4% of the
  time for named merchants and 99.7% for the long tail, and always in the first five. Against
  `search_text` the named figure was 97.7%, and 94.6% with `word_similarity`. Suggestions start at
  0.25; about 1% of the right merchants scored lower.
- **The trigram index isn't used.** Scoring every name means reading the dataset's merchants, about 665,
  which takes about 3 ms. The index stays for a catalog large enough to need it.
- **A suggestion can be another merchant altogether:** "costco" in Barranquilla, which has none,
  finds "Concesión Costera". Callers must treat `similar` as a guess.

## Consequences

- Even a compiler bug can't write data or run long queries, as long as the runner sends one
  statement per query (above).
- Preview deployments get isolated data. Branches are deleted with their last deployment, not
  with the pull request, so the 10-branch limit can run out; when it does, preview builds fail
  with a message that says so instead of touching production. The cleanup workflow removes a
  pull request's previews when it closes, which frees its branch.
- The Neon cold start after 5 idle minutes adds up to about a second to the first query.

## Alternatives considered

- **SQLite or an embedded database:** no per-preview branching on Vercel, no trigram index.
- **Prisma:** heavier client and generated engine; Drizzle stays close to the SQL the compiler
  emits and shows in "How this was answered".
- **Supabase:** comparable, but Neon's Vercel integration and branching fit previews better.
