# Threat model

What could go wrong with Lupa, who could cause it, what stops it, and what is accepted. It covers the app as
deployed and the repository that builds it. The controls are those of plan 10.4;
[ADR 0008](adr/0008-abuse-and-cost-controls.md) and [ADR 0011](adr/0011-cache-components-off-for-nonce-csp.md)
explain the two biggest. To report a problem, see [SECURITY.md](../SECURITY.md).

## What there is to protect

| Asset                          | Why it matters                                                         |
| ------------------------------ | ---------------------------------------------------------------------- |
| The DeepSeek API budget        | Real money: USD 0.50 a day and 5 a month, on a page open to anyone     |
| The secrets                    | The API key, the database URL, the Turnstile, IP hash and cron secrets |
| The visitors                   | What they type, their address, and what runs in their browser          |
| The repository and its release | Whoever can change main can change what every visitor runs             |
| The answers                    | A wrong number shown as right is the failure the app exists to avoid   |

The transactions, accounts and merchants aren't on the list. They are generated ([data.md](data.md)), the
same for everyone, and public in this repository. There are no accounts, sessions or cookies to steal.

## Who might try

- **A curious visitor** who types something hostile into the question or edits the URL.
- **A bot** that wants free use of a language model, or finds an open endpoint and calls it in a loop.
- **Another site** that frames Lupa, links to it with a prepared address, or gets a script into it.
- **Someone upstream:** a dependency, a GitHub Action or a pull request with bad code in it.

## Where trust ends

```mermaid
flowchart LR
  V[Browser] -- "question, URL, token" --> P[Proxy and routes]
  T[Cloudflare Turnstile] -- "token is valid" --> P
  P -- "clean question, catalog" --> A[AI module]
  A -- "messages, tool results" --> C[DeepSeek API]
  C -- "structured output, text" --> A
  A -- "query, trace, text" --> P
  P -- "bound parameters, as lupa_reader" --> D[(Postgres)]
  G[main on GitHub] -- "built by Vercel" --> P
```

Vercel builds the app from main, with production's secrets at hand. Everything that arrives over an arrow is
checked where it lands. That includes what comes back from the
model, which is treated like a visitor's input.

## The AI (OWASP Top 10 for LLM applications, 2025)

| Risk                                   | How it could happen here                                                              | What stops it                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| -------------------------------------- | ------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| LLM01 Prompt injection                 | A question, or the text in a link's filter, that tells the model to do something else | A question can only become a query, a choice or a fixed refusal, checked by Zod and `validateSpec`. The evals have questions like that, which must pass every time. An explanation is free text, so nothing a visitor writes may reach it: the only words of theirs in a query are the text filter, and the route refuses an answer that is empty. The model gets that text as it was looked for, folded, so it is part of a transaction's description, which is ours |
| LLM02 Sensitive information disclosure | A secret or somebody's data in a prompt, an answer or a log                           | No secret goes into a prompt, and the transactions are made up. A visitor's own words do go in ([Privacy](#privacy)). The reason that a log gets for a database error has no values in it (`src/db/reason.ts`, held by a lint rule). Visitors get codes, not reasons                                                                                                                                                                                                  |
| LLM05 Improper output handling         | Model text that becomes HTML, SQL or an address                                       | No model text is rendered as HTML. A query's values are bound parameters and its columns come from fixed lists. Refusals and choices are our own sentences                                                                                                                                                                                                                                                                                                            |
| LLM06 Excessive agency                 | The model does more than answer                                                       | One tool, which searches merchant names and only reads. Queries run in a read-only transaction as `lupa_reader`, which can select from five tables, for 2 seconds at most                                                                                                                                                                                                                                                                                             |
| LLM07 System prompt leakage            | Someone gets the prompt out                                                           | It's public in the repository. Nothing in it is secret                                                                                                                                                                                                                                                                                                                                                                                                                |
| LLM09 Misinformation                   | An explanation with a wrong number                                                    | Code computes every number. Once the text is finished, every number in it must be in the facts, or it's hidden (`src/core/numbers.ts`)                                                                                                                                                                                                                                                                                                                                |
| LLM10 Unbounded consumption            | A loop of live questions that uses up the budget, or a call without end               | In order: kill switch, examples, cache, Turnstile, limits per visitor and for everyone, and the budget, reserved before a call and settled after it. A call has 15 or 30 seconds, and ends when the visitor leaves. Then DeepSeek's prepaid balance                                                                                                                                                                                                                   |

The limits and the budget hold under parallel requests: tests send 20 at once, to the guards
(`src/server/guards.int.test.ts`) and through the whole route (`src/app/api/ai.int.test.ts`), and count the
calls that got to the model.

## The web

| Threat                                      | What stops it                                                                                                                                                                 |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A script injected into a page               | React escapes text. If something still got in, the Content Security Policy runs only scripts with the response's nonce, and what those load                                   |
| Lupa inside another site's frame            | `frame-ancestors 'none'`, and `X-Frame-Options` for older browsers                                                                                                            |
| A prepared link                             | The query in the URL is at most 4 KB and validated, and its question is shown as text. Opening a link never asks the AI                                                       |
| SQL in a parameter                          | No SQL is written from a visitor's text. Values are always bound, columns come from fixed lists, `%` and `_` are escaped in a search, and Postgres refuses a second statement |
| Hostile bodies                              | At most 32 KB, read with Zod. Errors name the field and never echo a stack or a database message                                                                              |
| A request that looks like it's from us      | Vercel writes the address headers over what a client sends. There are no cookies, so another site gains nothing by making a visitor's browser ask                             |
| Someone else calling the cron               | It needs `CRON_SECRET`, compared in constant time. Running it twice does no harm                                                                                              |
| A network that reads or changes the traffic | HSTS for two years                                                                                                                                                            |

### The headers

`src/server/security-headers.ts` has them all. `next.config.ts` sends the fixed ones with every response, and
`src/proxy.ts` gives each page its policy, with a nonce of 16 random bytes that is new every time. Both
replace whatever the visitor sent under those names. `e2e/security.spec.ts` reads them in five browsers. The
other end-to-end tests fail on a console error, which is how a browser reports what a policy blocked. Only a
path outside `/en` and `/es` that looks like a file, such as `/foo.txt`, has no policy: Next.js answers it with
its own "not found" page, which has nothing of the visitor's in it.

Four choices that might look like oversights:

- **`style-src-attr 'unsafe-inline'`.** The sizes of the charts' bars are style attributes in the server's
  HTML. An injected attribute could restyle an element, not run code. `<style>` elements are not allowed.
- **`challenges.cloudflare.com` beside `'strict-dynamic'`.** Browsers that know `'strict-dynamic'` ignore the
  host: Turnstile gets in because our own script loads it. The host is for browsers that don't. Its script
  can't have an integrity hash, since Cloudflare changes it.
- **No `upgrade-insecure-requests`.** Everything a page loads has a relative address, so it comes over https
  when the page did. WebKit applies the directive to `localhost` too, where the tests run without a certificate.
- **`Referrer-Policy: strict-origin-when-cross-origin`.** A page's address says what was asked. Other sites
  see only the host, which Turnstile needs.

## Privacy

- **What is kept:** questions, for 30 days, whether the AI, the cache or a recording answered them. Those that went
  to the AI are kept with a hash of the address. The footer and the About page say so, and ask people not to type
  personal information. The app's log lines have neither.
- **Who else gets it:** a question that needs the AI goes to DeepSeek, which stores data in China, and the address
  goes to Cloudflare with the bot check. The module isn't given the address, so DeepSeek doesn't get it. Our
  30 days don't apply to either. The footer names DeepSeek, so that people know before they ask, and the About page
  says all of it. DeepSeek doesn't say how long it keeps what comes through its API, or whether it trains on it
  ([ADR 0020](adr/0020-deepseek-instead-of-claude.md)).
- **Addresses** are never stored. The hash has a key that changes every UTC day, made from `IP_HASH_SECRET`,
  so a visitor can't be followed from one day to the next. The limits' counters have it too, and go after two
  days.
- **No cookies** apart from any of Turnstile's. The theme is in the browser's own storage.

## The repository and the build

| Threat                                            | What stops it                                                                                                                                                                                                                     |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A secret committed by accident                    | gitleaks before every commit and in CI, over the whole history. Secrets live only in Vercel and GitHub                                                                                                                            |
| A dependency with a known hole                    | `pnpm audit --prod` in CI, Dependabot and CodeQL. Exact versions, a frozen lockfile, and an ADR for every new one. The audit leaves out the tools that only build and test                                                        |
| An Action that changes under us                   | Every Action is pinned to a commit, and mise, which installs the tools, to a version and a checksum. Workflows start with read-only permissions or none                                                                           |
| A pull request from a fork                        | It gets no secrets. The one `pull_request_target` workflow runs main's code and skips forks                                                                                                                                       |
| A preview build that migrates production          | Production's host is recorded in the database, and a build that isn't production stops if it finds itself there ([ADR 0004](adr/0004-postgres-neon-drizzle.md))                                                                   |
| Hostile text aimed at the AI that writes the code | Issues, comments, diffs and reports are read as data (`CLAUDE.md`). A hook keeps it out of `src/ai/` and its merges. For `.env` files there are deny rules for the usual ways to read them, and for the API only the written rule |

## What is accepted

- **One visitor can use up the day's budget.** The limits allow an address 30 questions and 60 explanations a day.
  At the prices the evals aim for, that is about USD 0.60, more than the day's 0.50, and each needs a solved
  challenge. Live questions then stop until midnight UTC, and after ten such days until the 1st. Examples, stored
  answers and filters go on working, and nobody pays more than the cap. The limits are those of plan 7.8: tight
  enough to stop a loop, and loose enough for somebody who is really trying it out.
- **A streaming explanation is checked only at the end.** For the seconds that it takes to write, a wrong number can
  be on the page, beside "Writing…". The check itself looks at numbers: it can't tell that a right number is
  beside the wrong merchant, or that "more" should be "less".
- **The last calls can take the total slightly over the cap.** A call may cost more than was reserved for it. The
  next one is then refused. Behind that there is only DeepSeek's prepaid balance, which the evals use too.
- **The pages and every other route have no limit per visitor,** and `/api/explain` runs its query before the bot
  check ([ADR 0008](adr/0008-abuse-and-cost-controls.md)). They cost no API money. The CDN keeps
  the answers of `/api/query`, `/api/merchants` and `/api/stats` for a while, and a query ends after 2 or 3
  seconds. Volume alone could still tire the free
  database. That is Vercel's firewall's job, and out of scope in SECURITY.md.
- **The app's own database connection can write.** It keeps the budget, the limits, the cache and the log. Only
  queries that a visitor shapes run as `lupa_reader`, which protects against a mistake in the compiler, not
  against SQL written by an attacker. None gets that far.
- **People may type personal information anyway.** It's deleted after 30 days.

## Keeping it true

The security-reviewer agent (`.claude/agents/security-reviewer.md`) reads this file with every change to a
route, a guard, the database layer, the proxy, the headers, CI or a dependency. A new route, a new source of
input or a new external host is a change to this file too.
