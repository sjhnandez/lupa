# Architecture

Lupa turns a question about spending into a typed query, and ordinary code answers it. The model never
writes SQL and never sees a transaction. This page shows the parts, how a request moves through them,
and where each rule is enforced. The reasons are in the [decision records](adr/README.md).

**Built so far:** the data, the query engine, the read routes (M1), the explorer with its filters and views
(M2), the routes that ask the AI and the page's side of them (M3). Until the maintainer's module is in,
the AI is a scripted stand-in. Parts that don't exist yet are dashed below.

## The parts

```mermaid
flowchart LR
  U[Browser]
  U -->|query in the URL| Q["/api/query"]
  U -->|merchant name| K["/api/merchants"]
  U -->|question| A["/api/ask"]
  U -->|query| E["/api/explain"]

  Q --> V[Check the query] --> X[Compile to SQL] --> P[("Postgres, read-only role")]
  P --> R[Name and format the result] --> U
  K --> S[findMerchants] --> P

  A --> G["Guards: examples, cache, bot check, limits, budget"]
  E --> G
  G --> M["src/ai, the maintainer's module"]
  M -.->|Claude API| C[(Anthropic)]
  M -.->|merchant lookup| S
  E --> F["Facts, computed by code"] --> M

  D[generateDay] --> N[ensureDays] --> P

  classDef later stroke-dasharray: 5 5
  class M,C later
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

| Status | Code              | Meaning                                                                                      |
| ------ | ----------------- | -------------------------------------------------------------------------------------------- |
| 400    | `invalid_request` | A parameter is missing or wrong; `details` says which                                        |
| 400    | `invalid_spec`    | The query isn't valid for this dataset, or there is nothing to explain; `details` says where |
| 504    | `query_timeout`   | Postgres stopped the query after 2 seconds                                                   |
| 500    | `internal`        | Anything else; the reason is in the log and not in the answer                                |

If the missing days can't be added within 4 seconds, the answer comes from the days already there, says
`upToDate: false`, and isn't cached.

## Asking a question

`POST /api/ask` takes JSON: `question`, `locale`, `ds` and the Turnstile `token`. It answers with
`{ outcome, labels, meta }`: a query, a choice between queries or a fixed refusal, a sentence naming each
option of a choice (the browser doesn't have the merchants' names), and what making it took.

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

| Guard                                                 | Where                                          | Refuses with           |
| ----------------------------------------------------- | ---------------------------------------------- | ---------------------- |
| Kill switch                                           | [`ai-config.ts`](../src/server/ai-config.ts)   | 503 `ai_disabled`      |
| Recorded example                                      | [`examples.ts`](../src/server/examples.ts)     | –                      |
| 24-hour cache                                         | [`ai-cache.ts`](../src/server/ai-cache.ts)     | –                      |
| Bot check                                             | [`turnstile.ts`](../src/server/turnstile.ts)   | 403 `bot_check_failed` |
| 10 questions an hour and 30 a day, 400 among everyone | [`rate-limit.ts`](../src/server/rate-limit.ts) | 429 `rate_limited`     |
| Budget: USD 0.50 a day and 5 a month                  | [`ai-budget.ts`](../src/db/ai-budget.ts)       | 503 `budget_exhausted` |

A call that fails has a code too. The interface has a fixed message for each, in both languages:

| Status | Code             | Meaning                                                                        |
| ------ | ---------------- | ------------------------------------------------------------------------------ |
| 503    | `ai_busy`        | Anthropic is overloaded, or limits us. Not the visitor's limit, which is a 429 |
| 504    | `ai_timeout`     | No answer in 15 seconds, or 30 for an explanation                              |
| 422    | `ai_refused`     | The model declined                                                             |
| 502    | `invalid_output` | What came back isn't a valid query                                             |
| 502    | `ai_failed`      | Anything else; the reason is in the log                                        |

A 429 says when to come back, in `resetsAt` and the `Retry-After` header, and whose limit it is, in `scope`.
A `budget_exhausted` says whether the day or the month is used up, in `period`.

**When the visitor leaves, the call stops,** and the budget is still settled: that work runs in Next.js's
`after`. On Vercel a route hears about it only because `vercel.json` sets `supportsCancellation`.

What a question means is defined in the [interpretation rules](interpretation-rules.md), which the AI
module follows and the evals grade. [`evals/`](../evals) has 144 cases with their answers: `pnpm eval` asks
them, runs the expected query and the one that came back on the same data, and compares the two results.
Its report recommends a model by the rule of plan 9.6
([evals.md](evals.md), [ADR 0019](adr/0019-how-the-eval-runner-works.md)).

The `/evals` page shows the last report, `evals/reports/latest.json`, which is part of the build:
[`latest-report.ts`](../src/server/latest-report.ts) checks it against its schema, and
[`evals-content.tsx`](../src/components/evals/evals-content.tsx) draws it on the server. Until the first run on
real models it is the fake's, and the page says so. A new report changes the page once it is committed and
deployed.

## Usage and cost

`/stats` and `GET /api/stats` show the same numbers: the last 30 UTC days of `ai_requests`, today included, and
this month's budget. [`usage.ts`](../src/server/usage.ts) counts them with the four statements of
[`src/db/usage.ts`](../src/db/usage.ts), in one read-only snapshot, and keeps the result for 5 minutes, so no
number of visitors makes Postgres count more often. The CDN may keep the route's answer only for what is left
of those minutes.

- **Questions** are the rows of `/api/ask`, and **answers** are those of them that got one, by where it came from. A
  question that failed, that the budget refused or that the visitor gave up on has none: it counts among the
  questions and in the table of results, and nowhere else. Explanations are only in that table.
- **The time to an answer** is that of new answers. Failures, visitors who left and stored answers would say
  something else.
- **The budget** is what the guard counts, spent and set aside, against the cap it holds to now. The meter shows the
  month. It says "used up", for today or for the month, exactly when the guard would refuse the next question.

If the numbers can't be read in 5 seconds, the page says so and the rest of the site is untouched. A count that
takes longer is given up and not kept, so the next visitor starts a new one.

## Explaining a view

`POST /api/explain` takes the query, `s`, encoded as in the URL, with `ds`, `locale` and `token`. The server runs
that query itself and writes the facts from the result, so a visitor can't slip in numbers. When nothing
matches it answers 400, so they can't slip in words either ([threat model](threat-model.md)). Then come the
same guards, except that there are no recorded examples, and the limits are 20 an hour and 60 a day.

The answer is a stream of server-sent events. A refusal by a guard comes before it, as JSON with a status.

| Event   | Data                            | When                                     |
| ------- | ------------------------------- | ---------------------------------------- |
| `meta`  | `source`, `model`, `aiVersion`  | First                                    |
| `delta` | `text`                          | Any number of times                      |
| `done`  | `text`, `verified`, `meta`      | Last. Its text replaces the one streamed |
| `error` | `error`, one of the codes above | Last, instead of `done`                  |

Before `done`, `checkNumbers` reads every number in the text back and looks for it in the facts. If one isn't
there, `verified` is `false`: the interface hides the text, and it isn't cached.

## On the page

The ask bar is in the page's HTML, but what asking needs isn't: the code that calls the routes, Cloudflare's
script and the notices load when the visitor first reaches for the box or an example (ADR 0006, plan 10.3).

| What the visitor does or sees                                            | Where                                                            |
| ------------------------------------------------------------------------ | ---------------------------------------------------------------- |
| Asks, with Ctrl K or ⌘K to reach the box; one question at a time         | [`ask-bar.tsx`](../src/components/ask/ask-bar.tsx), `use-ask.ts` |
| Clicks an example: asked without a bot check, answered from a recording  | `use-ask.ts`                                                     |
| A token for each live question, invisible unless Cloudflare asks         | [`turnstile.ts`](../src/components/ask/turnstile.ts)             |
| A fixed, localized text for every refusal and failure (plan 4.6)         | [`ask-notice.tsx`](../src/components/ask/ask-notice.tsx)         |
| The controls the answer set carry a mark until they are edited           | [`ai-marks.ts`](../src/core/ai-marks.ts), `explorer/ai-mark.tsx` |
| The explanation streams; only a verified, finished one stays and is read | [`explain-panel.tsx`](../src/components/ask/explain-panel.tsx)   |
| "How this was answered": model, tokens, cost, time, searches, query, SQL | [`how-answered.tsx`](../src/components/ask/how-answered.tsx)     |

An answer that is a query goes into the URL with its question, `q`, as a new step in the history. Opening
that URL shows the view and the question and asks nothing. The marks live only in the page: a shared link has
none, since nothing was asked there.

## Where the code lives

| Folder                                                            | What it holds                                                                                                               |
| ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| [`src/core/`](../src/core/query.ts)                               | The QuerySpec, periods, the SQL compiler, the in-memory engine, results, facts and formatting                               |
| [`src/data/`](../src/data/materialize.ts)                         | The catalog, the generator, and adding days to Postgres ([data.md](data.md))                                                |
| [`src/db/`](../src/db/run-query.ts)                               | The schema, migrations, connections, the query runner and merchant search                                                   |
| [`src/server/`](../src/server/answer-query.ts)                    | What the routes share: answering a query, reading parameters, error answers, the clock, and the AI routes with their guards |
| [`src/app/api/`](../src/app/api/query/route.ts)                   | The routes: `query`, `merchants`, `ask`, `explain`, `stats`, `health`, `cron/daily`                                         |
| [`src/app/[locale]/`](../src/app/%5Blocale%5D/page.tsx)           | The pages, in `/en` and `/es`                                                                                               |
| [`src/components/`](../src/components/explorer/explorer-view.tsx) | The explorer, its filters and views, the charts, and the ask bar with what comes of a question (`ask/`)                     |
| [`src/ai-contract/`](../src/ai-contract/types.ts)                 | The types between the app and the AI module, and a stand-in for tests                                                       |
| [`src/ai/`](../src/ai/index.ts)                                   | The AI module, written by the maintainer by hand                                                                            |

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
| A summary contains only numbers computed by code       | `buildFacts` writes them, and `checkNumbers` reads them back before `/api/explain` ends                                                                     |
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
