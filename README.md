# Lupa

Ask about your spending in English or Spanish. An AI turns the question into a typed query;
ordinary code checks it, compiles it to SQL and runs it. The data is synthetic.

> **Status: in development.** The data, the query engine and the explorer are built: filters,
> charts and the list of transactions. The AI is next. The live demo arrives at
> https://lupa.superseb.xyz with the v1.0.0 launch (planned for January 2027). The full plan is in
> [docs/plan.md](docs/plan.md).

<!-- M6: GIF of an example, a typed question, a clarify and Explain; screenshots in both themes and both languages. -->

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
- **Evals** measure the AI module on three Claude models; the /evals page shows the latest
  report.

## Who wrote what

Claude Code generated the app, the data, the tests, CI/CD and these docs, working under
[CLAUDE.md](CLAUDE.md). The maintainer reviewed and merged every pull request until 2026-12-21; since then
Claude Code merges its own once CI is green ([ADR 0016](docs/adr/0016-the-session-merges-its-own-pull-requests.md)). The maintainer wrote the
AI module in [`src/ai/`](src/ai) by hand, from the `ai-handover` tag on. That boundary is enforced,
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
  M -->|Claude API| C[(Anthropic)]
  A --> V[Validate spec] --> U
  Q --> X[Compile spec to SQL] --> P[(Postgres, read-only role)]
```

Next.js 16 on Vercel, Postgres 17 on Neon, TypeScript throughout.

- [How it fits together](docs/architecture.md), and what exists so far
- [What a question means](docs/interpretation-rules.md), in English and Spanish
- [How the data is made](docs/data.md)
- [What the AI module must do](docs/ai-contract.md), for whoever writes it
- [How the AI is measured](docs/evals.md), and how to add a case
- [How it's run](docs/runbook.md): deploying, rolling back, replacing keys, switching the AI off
- [Whether the tests would notice](docs/mutation-testing.md): mutation testing, and what it can't tell
- [What could go wrong](docs/threat-model.md), what stops it, and what is accepted
- [The decisions and their reasons](docs/adr/README.md)

<!-- M4/M6: the eval table from evals/reports/latest.json, with a link to /evals. -->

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

## Scripts and tests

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
  30 days to debug and improve the AI, so please don't type personal information. IP addresses
  are stored only as daily-rotating hashes, for rate limits.
- **Accessibility:** the target is WCAG 2.2 AA, with zero axe violations and full keyboard and
  screen-reader support, checked on every pull request.

## Roadmap and license

After v1: CSV export and saved views, follow-up questions, embedding-based merchant search and a
third currency. [MIT](LICENSE) © 2026 the Lupa authors.

Merchant names appear only to make the data realistic; Lupa has no affiliation with them.
