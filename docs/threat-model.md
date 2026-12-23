# Threat model

What could go wrong with Lupa, who could cause it, what stops it, and what is accepted. It covers the app as
deployed and the repository that builds it. The controls are those of plan 10.4;
[ADR 0008](adr/0008-abuse-and-cost-controls.md) and [ADR 0011](adr/0011-cache-components-off-for-nonce-csp.md)
explain the two biggest. To report a problem, see [SECURITY.md](../SECURITY.md).

## What there is to protect

| Asset                          | Why it matters                                                         |
| ------------------------------ | ---------------------------------------------------------------------- |
| The Anthropic API budget       | Real money: USD 0.50 a day and 5 a month, on a page open to anyone     |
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
  A -- "messages, tool results" --> C[Claude API]
  C -- "structured output, text" --> A
  A -- "query, trace, text" --> P
  P -- "bound parameters, as lupa_reader" --> D[(Postgres)]
  G[GitHub Actions] -- "build" --> P
```

Everything that arrives over an arrow is checked where it lands. That includes what comes back from the
model, which is treated like a visitor's input.

## The AI (OWASP Top 10 for LLM applications, 2025)

| Risk                                   | How it could happen here                                                | What stops it                                                                                                                                                                                                                                        |
| -------------------------------------- | ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| LLM01 Prompt injection                 | A question that tells the model to do something else                    | The model can only answer with a query, a choice or a fixed refusal, checked by Zod and `validateSpec`. It sees the catalog and merchant names, never a transaction. The evals have safety cases that must pass every time                           |
| LLM02 Sensitive information disclosure | A secret or somebody's data in a prompt, an answer or a log             | None goes into a prompt. The database reason that a log gets has no values in it (`src/db/reason.ts`, held by a lint rule). Visitors get codes, not reasons                                                                                          |
| LLM05 Improper output handling         | Model text that becomes HTML, SQL or an address                         | No model text is rendered as HTML. A query's values are bound parameters and its columns come from fixed lists. Refusals and choices are our own sentences                                                                                           |
| LLM06 Excessive agency                 | The model does more than answer                                         | One tool, which searches merchant names and only reads. Queries run in a read-only transaction as `lupa_reader`, which can select from five tables, for 2 seconds at most                                                                            |
| LLM07 System prompt leakage            | Someone gets the prompt out                                             | It's public in the repository. Nothing in it is secret                                                                                                                                                                                               |
| LLM09 Misinformation                   | An explanation with a wrong number                                      | Code computes every number. Every number in the text must be in the facts, or the text is hidden (`src/core/numbers.ts`)                                                                                                                             |
| LLM10 Unbounded consumption            | A loop of live questions that uses up the budget, or a call without end | In order: kill switch, examples, cache, Turnstile, limits per visitor and for everyone, and the budget, reserved before a call and settled after it. A call has 15 or 30 seconds, and ends when the visitor leaves. Then Anthropic's own spend limit |

The limits and the budget hold under parallel requests: tests send 20 at once, to the guards
(`src/server/guards.int.test.ts`) and through the whole route (`src/app/api/ai.int.test.ts`), and count the
calls that got to the model.

## The web

| Threat                                      | What stops it                                                                                                                                     |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| A script injected into a page               | React escapes text. If something still got in, the Content Security Policy runs only scripts with the response's nonce, and what those load       |
| Lupa inside another site's frame            | `frame-ancestors 'none'`, and `X-Frame-Options` for older browsers                                                                                |
| A prepared link                             | The query in the URL is at most 4 KB and validated, and its question is shown as text. Opening a link never asks the AI                           |
| SQL in a parameter                          | Only the compiler writes SQL. Values are bound, `%` and `_` are escaped in a search, and the driver refuses a second statement                    |
| Hostile bodies                              | At most 32 KB, read with Zod. Errors name the field and never echo a stack or a database message                                                  |
| A request that looks like it's from us      | Vercel writes the address headers over what a client sends. There are no cookies, so another site gains nothing by making a visitor's browser ask |
| Someone else calling the cron               | It needs `CRON_SECRET`, compared in constant time. Running it twice does no harm                                                                  |
| A network that reads or changes the traffic | HSTS for two years                                                                                                                                |

### The headers

`src/server/security-headers.ts` has them all. `next.config.ts` sends the fixed ones with every response, and
`src/proxy.ts` gives each page its policy, with a nonce of 16 random bytes that is new every time. Both
replace whatever the visitor sent under those names. `e2e/security.spec.ts` reads them in five browsers. All
other end-to-end tests fail on a console error, which is how a browser reports what a policy blocked.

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

- **What is kept:** a live question, with a hash of the address, for 30 days. The footer and the About page say
  so, and ask people not to type personal information. The log lines have neither.
- **Addresses** are never stored. The hash has a key that changes every UTC day, made from `IP_HASH_SECRET`,
  so a visitor can't be followed from one day to the next.
- **No cookies** apart from any of Turnstile's. The theme is in the browser's own storage.

## The repository and the build

| Threat                                            | What stops it                                                                                                                                                   |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A secret committed by accident                    | gitleaks before every commit and in CI, over the whole history. Secrets live only in Vercel and GitHub                                                          |
| A dependency with a known hole                    | `pnpm audit --prod` in CI, Dependabot and CodeQL. Exact versions, a frozen lockfile, and an ADR for every new one                                               |
| An Action that changes under us                   | Every Action is pinned to a commit. Workflows start with read-only permissions or none                                                                          |
| A pull request from a fork                        | It gets no secrets. The one `pull_request_target` workflow runs main's code and skips forks                                                                     |
| A preview build that migrates production          | Production's host is recorded in the database, and a build that isn't production stops if it finds itself there ([ADR 0004](adr/0004-postgres-neon-drizzle.md)) |
| Hostile text aimed at the AI that writes the code | Issues, comments, diffs and reports are read as data (`CLAUDE.md`). Hooks keep it out of `src/ai/`, `.env` files and the API                                    |

## What is accepted

- **A patient bot can use up the day's budget.** With enough addresses and solved challenges, it could spend the
  USD 0.50. Live questions then stop until midnight UTC. Examples, stored answers and filters go on working,
  and nobody pays more than the cap.
- **The last calls can take the total slightly over the cap.** A call may cost more than was reserved for it. The
  next one is then refused, and Anthropic's spend limit is behind that.
- **`/api/query`, `/api/merchants` and the pages have no limit per visitor.** They cost no API money. The CDN keeps
  the API's answers for a minute or an hour, and a query ends after 2 seconds. Volume alone could still tire the free
  database. That is Vercel's firewall's job, and out of scope in SECURITY.md.
- **The app's own database connection can write.** It keeps the budget, the limits, the cache and the log. Only
  queries that a visitor shapes run as `lupa_reader`, which protects against a mistake in the compiler, not
  against SQL written by an attacker. None gets that far.
- **People may type personal information anyway.** It's deleted after 30 days.

## Keeping it true

The security-reviewer agent (`.claude/agents/security-reviewer.md`) reads this file with every change to a
route, a guard, the database layer, the proxy, the headers, CI or a dependency. A new route, a new source of
input or a new external host is a change to this file too.
