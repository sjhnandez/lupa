# Lupa

Ask about your spending in English or Spanish. An AI turns the question into a typed query;
ordinary code checks it, compiles it to SQL and runs it. The data is synthetic.

**[lupa.superseb.xyz](https://lupa.superseb.xyz)** · [How it works](docs/architecture.md) ·
[How the AI is measured](docs/evals.md) · [What the AI got wrong while building this](docs/ai-log.md)

> **Not launched yet.** Everything here is built but the module that calls DeepSeek, which the maintainer is writing
> by hand. Until it is in, a scripted stand-in answers, and the address above doesn't work yet. [What is left](docs/launch.md).

![A question about coffee sets the filters and draws a chart by month. Explain writes a sentence about it. A typed question about Uber rides becomes a list. A question that could mean two merchants asks which one.](docs/media/demo.gif)

_Filmed in demo mode, with the scripted stand-in. The film with the real AI comes with the launch._

| English, light                                                                                                                | Español, oscuro                                                                                                                        |
| ----------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| ![The explorer in English: this month's spending in Austin by category, with housing first](docs/media/explorer-en-light.png) | ![The explorer in Spanish, with the dark theme: this year's spending in Barranquilla, month by month](docs/media/explorer-es-dark.png) |

## What it does

Lupa ("magnifying glass" in Spanish) explores a year and a half of synthetic bank
transactions for two people, one in Austin (USD) and one in Barranquilla (COP). You ask
"restaurants over $30 since August, biggest first" or "¿cuánto gasté en Uber este mes?" and the
filters, table and charts update.

- **The model never writes SQL and never sees a transaction.** It returns a QuerySpec (or a
  clarifying choice, or a reason it can't help); code validates it and runs it as a read-only
  database role.
- **No AI required.** Every answer is also reachable through the filter controls, which show
  exactly what the model understood and can be edited.
- **Explain** streams a short summary, and every number in it is checked against the data
  before it stays on screen.
- **It says no.** Off-topic, impossible or hostile questions get a fixed text, and nothing runs.
  Explain is the only place where a visitor reads what the AI wrote.
- **It can't run up a bill.** Recorded examples, a cache, a bot check, limits per visitor and a budget
  in the database stand before every call.

## How well the AI works

<!-- evals:start (written by `pnpm readme:evals`) -->

**No model has been measured yet.** The 120 questions and 24 explanations are ready, and
a scripted stand-in that knows the answers passes them all, which shows only that the grading works.
The table comes with the first run on real models.

<!-- evals:end -->

A question counts as right when its query gives the same result as the expected one on the same data, however it is
written. [How it's measured](docs/evals.md) has the method, the two splits and the rule that picks the model, which was
written before any result. The app's /evals page shows every number, and each wrong answer.

## Who wrote what

Claude Code generated the app, the data, the tests, CI/CD and these docs, working under
[CLAUDE.md](CLAUDE.md). The maintainer reviewed and merged every pull request until 2026-12-21; since then
Claude Code merges its own once CI is green ([ADR 0016](docs/adr/0016-the-session-merges-its-own-pull-requests.md)). The
AI module, [`src/ai/`](src/ai), is the maintainer's to write by hand, from the `ai-handover` tag on. So far it is one
line that passes the stand-in along. That boundary is enforced,
not just promised: Claude Code's permissions and a hook block it from writing there, and the
`authorship` job in [CI](.github/workflows/ci.yml) ([`scripts/authorship.ts`](scripts/authorship.ts))
fails any pull request that touches `src/ai/` with a commit co-authored by Claude, and any such commit
on main after the tag ([ADR 0010](docs/adr/0010-authorship-boundary-and-model-selection.md)). Check it
yourself with `git log -- src/ai`: every commit there after `ai-handover` is the maintainer's, with no
`Co-Authored-By: Claude` trailer. Mistakes the AI made along the way, and how they were caught, are in the
[AI log](docs/ai-log.md).

## Architecture

```mermaid
flowchart LR
  U[Browser] -->|spec in URL| Q[/api/query/]
  U -->|question| A[/api/ask/]
  A --> G[Guards: examples, cache, bot check, limits, budget]
  G --> M[src/ai: the maintainer's module]
  M -->|DeepSeek API| C[(DeepSeek)]
  A --> V[Validate spec] --> U
  Q --> X[Compile spec to SQL] --> P[(Postgres, read-only role)]
```

The query spec is the one thing everything shares: the filters write it, the AI returns it, and the address of the page
holds it. So any answer can be reached without the AI, edited by hand and sent as a link.

## The stack, and why

| Part                 | Choice                                  | Why                                                                                                                                     |
| -------------------- | --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| App                  | Next.js 16, React 19, TypeScript strict | The first view is in the page's HTML, and the types reach from the database to the chart                                                |
| Data                 | Postgres 17 on Neon, with Drizzle       | Real SQL, a role that can only read, and a branch of the database for each preview ([ADR 0004](docs/adr/0004-postgres-neon-drizzle.md)) |
| Contract with the AI | Zod                                     | One schema checks the model's output, the URL and the API ([ADR 0002](docs/adr/0002-ai-boundary-query-spec.md))                         |
| Charts               | SVG of our own, on d3's scales          | Arrow keys, tables and contrast themes work the same in each ([ADR 0006](docs/adr/0006-ui-kit-charts-and-theme.md))                     |
| Languages            | next-intl                               | Two complete languages, held together by a check ([ADR 0007](docs/adr/0007-url-state-and-i18n.md))                                      |
| Hosting              | Vercel, in the region of the database   | A preview for every pull request, for free ([ADR 0001](docs/adr/0001-framework-toolchain-and-hosting.md))                               |

[All the decisions](docs/adr/README.md) say what else was considered and what each one costs.

## More to read

- [How it fits together](docs/architecture.md), request by request
- [What a question means](docs/interpretation-rules.md), in English and Spanish
- [How the data is made](docs/data.md)
- [What the AI module must do](docs/ai-contract.md), for whoever writes it
- [How it's run](docs/runbook.md): deploying, rolling back, replacing keys, switching the AI off
- [What could go wrong](docs/threat-model.md), what stops it, and what is accepted
- [How it's tested](docs/testing.md), and [whether the tests would notice](docs/mutation-testing.md)
- [How accessibility is checked](docs/accessibility.md)
- [The words it uses](docs/i18n-glossary.md) in each language

## Run it locally

No API key needed: the app runs with a scripted stand-in for the AI ("demo mode").

Requirements: [mise](https://mise.jdx.dev) (it installs the pinned Node 24, pnpm and gitleaks)
and Docker.

```sh
mise install
pnpm install
pnpm db:up            # Postgres in Docker
pnpm db:migrate       # tables
pnpm db:seed          # accounts, categories and merchants
pnpm db:materialize   # a year and a half of transactions
AI_IMPL=fake pnpm dev # http://localhost:3100
```

Then http://localhost:3100/api/merchants?ds=us&q=starbux finds Starbucks.

## Tests

CI runs the checks on every pull request, and mutation testing every week. The query engine is written twice, once in SQL and once in
memory, and the two are compared on random queries. Mutation testing breaks the code on purpose and asks whether a
test notices ([how it's tested](docs/testing.md)).

| Command                 | What it does                                                       |
| ----------------------- | ------------------------------------------------------------------ |
| `pnpm check`            | Every local gate, in the order CI runs them                        |
| `pnpm test`             | Unit and component tests (Vitest, Testing Library)                 |
| `pnpm test:storybook`   | Every component story in a real browser, in both themes, with axe  |
| `pnpm test:integration` | Postgres tests in throwaway containers (Testcontainers)            |
| `pnpm test:e2e`         | Playwright with axe: Chromium, Firefox, WebKit, Pixel 7, iPhone 15 |
| `pnpm test:visual`      | Screenshot tests inside the official Playwright image              |
| `pnpm lighthouse`       | Lighthouse CI on the production build                              |
| `pnpm mutation`         | Mutation testing of the core logic (StrykerJS)                     |
| `pnpm examples:record`  | Tries the 48 example questions on the stand-in AI                  |
| `pnpm bench:query`      | Times `/api/query` against a local production server               |

## Security, privacy and accessibility

- **Security:** Zod on every input, a read-only database role with a 2-second timeout, a
  bot check and rate limits on live AI calls, and a monthly AI budget of USD 5 enforced in the
  database. Report vulnerabilities as described in [SECURITY.md](SECURITY.md).
- **Privacy:** no accounts and no cookies (apart from the bot check's). Questions are kept for
  30 days to debug and improve the AI, and go to DeepSeek, which stores data in China, when a live answer
  is needed. So please don't type personal information. IP addresses
  are stored only as daily-rotating hashes, for rate limits.
- **Accessibility:** the target is WCAG 2.2 AA, with zero axe violations and full keyboard and
  screen-reader support, checked on every pull request.

## Limitations

- The data is synthetic, and there are only two people in it. You can't bring your own.
- Each question stands alone: "and last year?" means nothing to it.
- The interpretation rules decide what "this month" or "the weekend" means. They are written down, but they are one opinion.
- The AI has USD 5 a month. When that is gone, new questions wait for the next month, and the rest goes on working.
- After five quiet minutes the database sleeps, and the next visitor waits about a second.
- Nobody who uses a screen reader every day has tried it.

## Roadmap and license

After v1: CSV export and saved views, follow-up questions, embedding-based merchant search and a
third currency. [MIT](LICENSE) © 2026 the Lupa authors.

Merchant names appear only to make the data realistic; Lupa has no affiliation with them.
