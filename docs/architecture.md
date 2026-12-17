# Architecture

Lupa turns a question about spending into a typed query, and ordinary code answers it. The model never
writes SQL and never sees a transaction. This page shows the parts, how a request moves through them,
and where each rule is enforced. The reasons are in the [decision records](adr/README.md).

**Built so far:** the data, the query engine, the read routes (M1), and the explorer with its filters
and views (M2). The question box and the summaries come in M3. Parts that don't exist yet are dashed
below.

## The parts

```mermaid
flowchart LR
  U[Browser]
  U -->|query in the URL| Q["/api/query"]
  U -->|merchant name| K["/api/merchants"]
  U -.->|question| A["/api/ask"]
  U -.->|query| E["/api/explain"]

  Q --> V[Check the query] --> X[Compile to SQL] --> P[("Postgres, read-only role")]
  P --> R[Name and format the result] --> U
  K --> S[findMerchants] --> P

  A -.-> G["Guards: examples, cache, bot check, limits, budget"]
  E -.-> G
  G -.-> M["src/ai, the maintainer's module"]
  M -.->|Claude API| C[(Anthropic)]
  M -.->|merchant lookup| S
  E -.-> F["Facts, computed by code"] -.-> M

  D[generateDay] --> N[ensureDays] --> P

  classDef later stroke-dasharray: 5 5
  class A,E,G,M,C later
```

**Everything meets in the QuerySpec,** a small JSON object that says what to show: filters and one of
five views. The filter controls write one, the AI module will return one, and the URL carries one. So
every answer can be reached without the AI, and a shared link reproduces it.

## Opening a view

The first view comes with the page: the server checks the URL and calls `answerQuery` itself. After that,
each change goes through `/api/query`, and the previous answer stays on screen until the next arrives.

```mermaid
sequenceDiagram
  participant U as Browser
  participant C as Vercel CDN
  participant R as /api/query
  participant D as Postgres
  U->>C: GET with dataset, query, language and page
  alt answered in the last minute
    C-->>U: the stored answer
  else
    C->>R: the request
    R->>R: decode the query and check it against the catalog
    R->>D: add missing days (at most every 10 minutes)
    par as lupa_reader, 2 seconds at most
      R->>D: the view
    and
      R->>D: the stat tiles
    end
    D-->>R: rows
    R->>R: add names, shares and changes
    R-->>C: result, SQL, upToDate
    C-->>U: the answer
  end
```

When something goes wrong, the route answers with JSON and a code
([ADR 0007](adr/0007-url-state-and-i18n.md)):

| Status | Code              | Meaning                                                       |
| ------ | ----------------- | ------------------------------------------------------------- |
| 400    | `invalid_request` | A parameter is missing or wrong; `details` says which         |
| 400    | `invalid_spec`    | The query isn't valid for this dataset; `details` says where  |
| 504    | `query_timeout`   | Postgres stopped the query after 2 seconds                    |
| 500    | `internal`        | Anything else; the reason is in the log and not in the answer |

If the missing days can't be added within 4 seconds, the answer comes from the days already there, says
`upToDate: false`, and isn't cached.

## Asking a question (M3)

This is the plan for `/api/ask`. The guards, `findMerchants`, `/api/query` and the checks on a query exist
today; the route that joins them comes next.

```mermaid
sequenceDiagram
  participant U as Browser
  participant R as /api/ask
  participant G as Guards
  participant A as src/ai (parse)
  participant C as Claude API
  participant T as findMerchants
  participant D as Postgres
  U->>R: question, language, dataset, Turnstile token
  R->>G: examples, cache, bot check, limits, budget
  G-->>R: go (or a recorded or cached answer)
  R->>A: parse(input, model, signal)
  A->>C: messages, schema, tool
  C-->>A: tool call
  A->>T: merchant name
  T->>D: exact, word, then similar names (as lupa_reader)
  D-->>T: rows
  T-->>A: matches, each with how it matched
  A->>C: tool result
  C-->>A: structured outcome
  A-->>R: outcome and trace
  R->>R: check the query, settle the budget, log, cache
  R-->>U: a query, a choice or a refusal, and its cost
  U->>U: update the URL, the controls and their markers
  U->>R: GET /api/query
```

**The guards run from the cheapest to the dearest,** and the first that has an answer or a reason to refuse
ends the request ([ADR 0008](adr/0008-abuse-and-cost-controls.md)):

| Guard                                                 | Where                                          | Refuses with                  |
| ----------------------------------------------------- | ---------------------------------------------- | ----------------------------- |
| Kill switch                                           | [`ai-config.ts`](../src/server/ai-config.ts)   | 503 `ai_disabled`             |
| Recorded example                                      | [`examples.ts`](../src/server/examples.ts)     | –                             |
| 24-hour cache                                         | [`ai-cache.ts`](../src/server/ai-cache.ts)     | –                             |
| Bot check                                             | [`turnstile.ts`](../src/server/turnstile.ts)   | 403 `bot_check_failed`        |
| 10 questions an hour and 30 a day, 400 among everyone | [`rate-limit.ts`](../src/server/rate-limit.ts) | 429, with the seconds to wait |
| Budget: USD 0.50 a day and 5 a month                  | [`ai-budget.ts`](../src/db/ai-budget.ts)       | 503 `budget_exhausted`        |

What a question means is defined in the [interpretation rules](interpretation-rules.md), which the AI
module follows and the evals grade.

## Where the code lives

| Folder                                                  | What it holds                                                                                                           |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| [`src/core/`](../src/core/query.ts)                     | The QuerySpec, periods, the SQL compiler, the in-memory engine, results, facts and formatting                           |
| [`src/data/`](../src/data/materialize.ts)               | The catalog, the generator, and adding days to Postgres ([data.md](data.md))                                            |
| [`src/db/`](../src/db/run-query.ts)                     | The schema, migrations, connections, the query runner and merchant search                                               |
| [`src/server/`](../src/server/answer-query.ts)          | What the routes share: answering a query, reading parameters, error answers, the clock, and the guards of the AI routes |
| [`src/app/api/`](../src/app/api/query/route.ts)         | The routes: `query`, `merchants`, `health`, `cron/daily`                                                                |
| [`src/app/[locale]/`](../src/app/%5Blocale%5D/page.tsx) | The pages, in `/en` and `/es`                                                                                           |
| [`src/ai-contract/`](../src/ai-contract/types.ts)       | The types between the app and the AI module, and a stand-in for tests                                                   |
| [`src/ai/`](../src/ai/index.ts)                         | The AI module, written by the maintainer by hand                                                                        |

**`src/core/` does no I/O.** It reads no clock, network or database: the date and the rows are passed in.
Its one tie to the database is that the compiler imports the table definitions, to name the columns.

## Rules, and what enforces them

| Rule                                                   | Enforced by                                                                                                                                                 |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SQL and the meaning of a query agree                   | Two implementations, one in SQL and one in memory. A test compares them on 800 random queries ([ADR 0005](adr/0005-query-engine-compiler-and-reference.md)) |
| A query can only read, and only the data tables        | The `lupa_reader` role, a read-only transaction, and one statement at a time ([ADR 0004](adr/0004-postgres-neon-drizzle.md))                                |
| No text from a question becomes SQL                    | Columns come from fixed lists, and every value is a bound parameter                                                                                         |
| No query runs long                                     | Postgres stops it after 2 seconds. The URL carries at most 4 KB                                                                                             |
| The same question on the same date has the same answer | The generator is a pure function, and tests fix the date with `LUPA_TODAY` ([ADR 0003](adr/0003-synthetic-deterministic-data.md))                           |
| A summary contains only numbers computed by code       | `buildFacts` writes them and `checkNumbers` reads them back. The route that uses them comes in M3                                                           |
| `src/ai/` is written by hand                           | Permissions, a hook and a CI job ([ADR 0010](adr/0010-authorship-boundary-and-model-selection.md))                                                          |

## Where it runs

- **Vercel** builds and serves the app from `iad1`, next to the database. Each build first migrates the
  database, writes the catalog and adds missing days.
- **Neon** runs Postgres 17. Every pull request gets a copy of the production database, so a preview
  can't change production's data. After five idle minutes Neon sleeps, and the next query waits about a
  second.
- **Locally and in CI,** Postgres runs in Docker and the AI is a stand-in, so no key is needed.

`/api/health` says whether the database answers, whether the AI is configured and switched on, and whether
its budget has room for another question.
