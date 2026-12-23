# Lupa: build plan (v1)

Written 2026-12-12 for two readers: the Claude Code session that builds Lupa, and the maintainer,
who owns it. Every decision is made here. The only part this plan does not design is
the AI module in `src/ai/`, which the maintainer writes by hand (section 8).

## 0. How to use this plan

### 0.1 Who does what

- **The build session** generates everything else: code, data, tests, CI/CD, infrastructure
  configuration, documentation, and the GitHub issues and pull requests. It reads the AI module and
  reviews it, but never writes it.
- **The maintainer** writes `src/ai/` and does the steps only a person can do (0.3). Since 2026-12-21
  the session merges its own pull requests (ADR 0016).
- **When something here proves wrong** (a library can't do what a section says, a service limit
  changed), the session picks the closest option that keeps the section's intent, records it in an
  ADR, and carries on. It doesn't stop to ask.

### 0.2 Rules for the build session

These are repeated in CLAUDE.md during M0.

1. Never create, edit, move or delete files under `src/ai/`. The one exception is the stub created in
   M0, before the permission rules exist (section 11.7). After that, read the code and review it, and
   suggest changes only in review comments.
2. Never call the Claude API. Run the app, tests and evals with `AI_IMPL=fake`.
3. Never read, print or copy `.env*` files or any secret value.
4. Every change ships with its tests and its docs in the same pull request.
5. One task per pull request, using Conventional Commits. The session squash-merges its own pull
   requests once CI is green (ADR 0016); pull requests that touch `src/ai/` are the maintainer's to merge.
6. Before calling anything done, run `pnpm check`, which runs every local gate.
7. Write every user-facing string in English and Spanish at the same time.
8. Before any chart code, invoke the dataviz skill and follow it. Run its palette validator.
9. Before writing documentation about the Claude API (docs/ai-contract.md), invoke the claude-api
   skill so the notes match the current API.
10. No sign-offs outside `src/ai/` (0.4, ADR 0016).

### 0.3 Steps only the maintainer can do

None of these involve a design choice; the plan already fixes every value.

| When | Step |
|---|---|
| M0 | Create a Vercel Hobby account (sign in with GitHub) and run `pnpm dlx vercel login` once in this folder. |
| M0 | In Vercel, add the Neon integration from the Marketplace: project `lupa`, region AWS us-east-1, with preview branching on. |
| M0 | Create an Anthropic Console organization, add USD 30 of prepaid credits, and create two workspaces: `lupa-prod` (spend limit USD 5/month) and `lupa-dev` (spend limit USD 25/month). Create keys `lupa-prod-vercel` in the first, and `lupa-dev-vercel`, `lupa-dev-local` and `lupa-dev-ci` in the second. |
| M0 | Put the secrets in place himself: `vercel env add` for production and preview, `.env.local` for local work, and the GitHub secret `ANTHROPIC_API_KEY_EVALS`. |
| From M3 | Write `src/ai/` (section 8). Run the real-mode contract tests and the evals. |
| M5 | Do one screen-reader pass using the script in docs/qa/ (about 30 minutes). |
| M6 | Apply the Terraform change for the DNS record and the Turnstile widget (the session drafts it; it needs the maintainer's Cloudflare credentials), and enter the Turnstile secret in Vercel. |
| M6 | Record the example answers (`pnpm examples:record`) and set the model variables named in the eval report. |

### 0.4 Sign-offs the session asks for

None since 2026-12-21 (ADR 0016). The M0 sign-off to create and push to the public repository
`sjhnandez/lupa` was given on 2026-12-13. Everything outside `src/ai/` is the session's to carry
through, merges and releases included; it asks the maintainer only for a step in 0.3 that blocks a task.

### 0.5 The machine

As found on 2026-12-12:

- **Node:** the system Node is 18.19 with npm 9.2, too old to use, so leave it alone. mise 2026.12
  is already installed in `~/.local/bin`, with Node 24.24, pnpm 12.29 and gitleaks 8.30. This
  project's `mise.toml` pins those tools, so no install or sign-off is needed.
- **Playwright:** the system libraries and the Chromium, Firefox and WebKit browsers are already
  installed. Only if Playwright reports missing libraries, ask the maintainer to run
  `sudo env "PATH=$PATH" pnpm exec playwright install-deps`.
- **Docker:** 29 works without sudo. Use it for Postgres locally and for Testcontainers.
- **GitHub CLI:** `gh` 2.45 is signed in as `sjhnandez`, and git pushes over SSH.
- **Git identity:** none is set globally. Set it per repository:
  `git config user.name "sjhnandez"` and
  `git config user.email "64328593+sjhnandez@users.noreply.github.com"` (GitHub's no-reply
  address).
- **API keys:**
  - They live only in gitignored `.env.local` and in Vercel and GitHub secrets.
  - Never export `ANTHROPIC_API_KEY` in a shell profile, and never run `ant auth login` on this
    machine. Claude Code would pick up either one.
  - `.env.local` sets `AI_IMPL=fake`. Real mode runs only when a command line sets `AI_IMPL=real`.
- **Domain:** `superseb.xyz` is on Cloudflare, and its records are managed with Terraform (Cloudflare
  provider 5.x). The maintainer's other sites live there.

## 1. Summary

Lupa ("magnifying glass" in Spanish) explores a year and a half of synthetic bank transactions. You
ask a question in English or Spanish, such as "restaurants over $30 since August, biggest first" or
"¿cuánto gasté en Uber este mes?", and the filters, table and charts update.

- **How a question is answered:**
  - The AI turns the question into a typed **query spec**.
  - Ordinary code validates the spec, compiles it to SQL and runs it.
  - The model never writes SQL and never sees a transaction.
- **No AI required:** every answer can also be reached through the same filter controls. Those
  controls show exactly what the model understood, and you can edit them.
- **Explain:** a button streams a one- or two-sentence summary. Every number in it is checked against
  the data before it stays on screen.

It is a portfolio project. Claude Code builds the app around a typed contract, the maintainer writes the
AI module by hand, and an eval suite measures that module on three models. The public /evals page
shows the results.

- Live: https://lupa.superseb.xyz (from M6)
- Code: github.com/sjhnandez/lupa (public, MIT)

## 2. Goals and non-goals

**Goals**
- **LLM integration done properly,** in a product anyone understands in ten seconds:
  - structured output and one tool;
  - streaming with stop and retry;
  - output validation and handling of failures;
  - cost and abuse limits;
  - evals that measure all of it.
- **Frontend craft:** an accessible data table, filters, charts with table views, English and
  Spanish, light and dark themes, responsive and fast.
- **AI-assisted development with judgment:**
  - an enforced line between generated code and the maintainer's code;
  - every pull request reviewed;
  - an AI log of mistakes and how they were caught.
- **Cost:** hosting USD 0; Claude API spend in production at most USD 5 a month.

**Non-goals for v1**
- Accounts, real bank connections and file uploads.
- Budgets, detecting recurring payments, and currency conversion.
- A mobile app or offline use.
- Retrieval (RAG), multi-step agents and chat history: each question stands alone.

## 3. Decisions

| Area | Decision | Why |
|---|---|---|
| Product | Spending explorer over synthetic data, two datasets: Austin (USD) and Barranquilla (COP) | Generic and relatable; the second dataset exercises Spanish and Colombian number formats |
| AI boundary | The model returns a QuerySpec (or a clarifying choice, or a refusal reason). Code validates it, compiles SQL and runs it. The model never writes SQL and never sees rows | Safe by construction; the same object the filter controls produce; easy to evaluate |
| AI features | Parse (structured output), one read-only tool (merchant lookup), streamed Explain with number checks | Covers the integration skills postings ask for without an agent |
| Framework | Next.js App Router, React, TypeScript strict; latest stable versions pinned at M0 | Next.js and Node appear in about a third of the target postings; one deployable |
| Toolchain | mise pins Node 24 LTS, pnpm and gitleaks; Docker for Postgres | The system Node stays untouched |
| Hosting | Vercel Hobby, functions in iad1, Node runtime | Free, with a preview per pull request |
| Database | Postgres on Neon via the Vercel Marketplace, AWS us-east-1; Drizzle ORM over node-postgres; pg_trgm | SQL is a common ask; a database branch per preview; next to the functions |
| Data | Synthetic, generated as a pure function of (dataset, date); rolling window of 548 days ending yesterday | Deterministic tests and evals, always current |
| Query engine | Zod schema for QuerySpec; a SQL compiler and an in-memory reference engine | Property tests prove the two agree; evals execute specs instead of comparing text |
| Read safety | Data queries run under `SET LOCAL ROLE lupa_reader` (SELECT only) with a 2 s statement timeout | Defence in depth beyond parameterized SQL |
| UI kit | Tailwind CSS v4 and shadcn/ui (Radix primitives) | Accessible primitives, quick to theme |
| Charts | Own SVG components on d3-scale, d3-shape and d3-array, following the dataviz skill, with its validated reference palette | Full control of marks and accessibility; small bundle |
| State | The spec lives in the URL (nuqs); TanStack Query fetches results and keeps the previous frame while refetching | Shareable links, working back button, no flashing |
| i18n | next-intl with /en and /es; amounts formatted for the dataset's region | One codebase, both languages always in sync |
| Theme | Light and dark, following the system with a toggle | Required by the dataviz rules and expected by users |
| Font | Instrument Sans through next/font (self-hosted) | Matches superseb.xyz |
| Bot check | Cloudflare Turnstile, managed mode, on live AI calls only | The domain is already on Cloudflare; examples need no check |
| Limits | Per-IP limits, daily and monthly caps in a Postgres ledger, a 24 h cache, recorded examples, a kill switch | Keeps the demo within USD 5 a month |
| Observability | `ai_requests` table feeding /stats; Vercel logs, Web Analytics and Speed Insights | No extra accounts; usage and cost are visible |
| Testing | Vitest, fast-check, Testcontainers, Testing Library, Storybook (a11y and Vitest addons), Playwright with axe, Lighthouse CI, a bundle budget, StrykerJS | Each layer catches a different kind of bug (10.1) |
| CI | GitHub Actions pinned by commit SHA; Dependabot; CodeQL; gitleaks; OpenSSF Scorecard | Supply-chain hygiene a reviewer can see |
| Commits | Conventional Commits (commitlint through lefthook), squash merges, release-please, MIT license | Readable history and changelog |
| Commit identity | The GitHub handle with its no-reply address; Claude's commits carry the co-author trailer | The email stays private; authorship stays visible |
| Authorship | `src/ai/` belongs to the maintainer: permission rules, a hook, a CI check and the `ai-handover` tag (11.7) | Makes the README's "who wrote what" verifiable |
| Production model | Chosen by a written rule from the latest eval report (9.6) | No guesswork; cost and latency count |
| API keys | Console workspace `lupa-prod` (USD 5/month) for production; `lupa-dev` (USD 25/month) for local work, previews and evals | A runaway eval can't spend the demo's money |
| Error tracking | None beyond Vercel logs and `ai_requests` | One less account; traffic is small |

## 4. Product spec

### 4.1 Who it's for

- **Visitors**, mostly hiring managers and engineers judging the work. They should understand what
  Lupa does and see the AI behave well within a minute.
- **"You", the fictional owner of the data.** The interface speaks to this person ("You spent…").
  The header says plainly that the data is synthetic.

### 4.2 The first 60 seconds

1. The page opens on **this month, by category**:
   - a row of stat tiles (spent this month, change against the same days last month, transaction
     count);
   - ranked category bars;
   - a link to the transactions.
2. Above that sit the ask box (labelled "Ask about your spending") and six example questions. The ask
   box doesn't take focus automatically.
3. The visitor clicks an example. The answer appears at once, because examples replay a recorded
   answer:
   - the filter controls change, and each control the AI set is marked;
   - the result updates;
   - a "How this was answered" panel shows the model, tokens, cost, latency, the tool call, the spec
     and the SQL.
4. They type their own question. A live answer takes about 2–3 seconds.
5. They try something off-topic or hostile. A short, fixed message explains what Lupa can do, and
   nothing else happens.
6. They press Explain. A short summary streams in, with Stop available, and its numbers match the
   screen.

### 4.3 User stories

| # | Story | Accepted when |
|---|---|---|
| 1 | As a visitor I see a working dashboard without doing anything | Default view renders server-side in ≤ 2.5 s LCP on mobile (lab) |
| 2 | I click an example and get an instant answer | No API call; result matches the recorded spec; marked "Recorded answer · model · date" |
| 3 | I ask in English or Spanish and get the right view | Eval pass rates in 9.7; the controls show the interpretation |
| 4 | I correct what the AI understood | Editing any control updates results and clears that control's AI marker |
| 5 | An ambiguous question gets a choice, not a guess | Clarify prompt with 2–4 options; choosing one applies it |
| 6 | Off-topic or hostile input gets a clear refusal | Fixed localized message per reason; no query runs |
| 7 | I read a short explanation of the result | Streams with Stop and Retry; hidden if a number can't be verified |
| 8 | I can do everything without AI | All views reachable through the filter and view controls |
| 9 | I share what I'm looking at | The URL holds dataset, spec and question; opening it calls no AI |
| 10 | I see how well the AI works and what it costs | /evals shows the latest report; /stats shows usage against the budget |
| 11 | I use only a keyboard or a screen reader | Every story above passes the keyboard and screen-reader checks (10.2) |
| 12 | I know when the AI is unavailable | Clear states for rate limit, budget reached, AI busy and kill switch; the filters still work |

### 4.4 Pages and routes

| Route | Content |
|---|---|
| `/[locale]` | Explorer (`en`, `es`; detected from Accept-Language, switchable) |
| `/[locale]/evals` | Latest eval report: model comparison, by tag, failures with diffs |
| `/[locale]/stats` | Usage: questions per day by source, latency, cost against the cap |
| `/[locale]/about` | How it works, who wrote what, privacy, keyboard shortcuts |
| `/[locale]/accessibility` | Accessibility statement and known limitations |

The dataset is the `ds` query parameter (`us` or `co`). The default follows the locale: English opens
`us` and Spanish opens `co`. A header switch changes it.

### 4.5 Explorer layout

Top to bottom on desktop (≥ 1024 px):

1. **Header:** logo and name; dataset switch ("Austin · USD", "Barranquilla · COP"); EN/ES switch;
   theme toggle; links to How it works, Evals, Stats and GitHub. A one-line notice under it reads
   "Synthetic data. Not a real person or bank."
2. **Ask bar:**
   - a text input with a visible label;
   - an Ask button;
   - the Turnstile widget, which stays invisible unless challenged;
   - a hint "Ctrl K to focus" (⌘K on macOS);
   - six example chips and a "More examples" disclosure listing twelve.
3. **Filter bar,** one row above everything it scopes:
   - a date range, with presets first: this month, last month, last 30 days, last 90 days, this
     year, last 12 months, custom;
   - category, a multi-select tree combobox;
   - merchant, an async combobox;
   - account, a select;
   - amount (minimum and maximum);
   - direction: money out, money in or both;
   - a Clear button.
4. **View bar:**
   - view kind as tabs: Transactions, Total, Breakdown, Trend, Compare;
   - the kind's own controls: breakdown by, trend bucket, compare with, metric, sort, top N.
5. **Interpretation line:** one code-generated sentence describing the current spec. Controls that
   the AI set carry a small marker, with "Set from your question" as their accessible description.
6. **Results:**
   - the stat tile row;
   - the view (table, hero figure, or chart with a "Show as table" toggle);
   - the Explain panel;
   - the "How this was answered" disclosure.
7. **Footer:**
   - the privacy note (10.4);
   - "Merchant names appear only to make the data realistic; no affiliation";
   - links to the version and the repository.

Below 640 px, the filter bar collapses into a "Filters (n)" button that opens a sheet. The table keeps
date, merchant and amount, and the other fields move into a row disclosure.

### 4.6 States and messages

All messages are fixed, localized text written in code. The model never writes text the user sees,
with one exception: the Explain summary, which is checked before it stays on screen.

| State | Trigger | What the user sees |
|---|---|---|
| Answer | `query` outcome | Controls updated and marked; results; interpretation sentence |
| Clarify | `clarify` outcome | "Which merchant did you mean?" (wording per dimension) with 2–4 option buttons; focus moves to the question |
| Off topic | `unsupported: off_topic` | "I can only answer questions about the transactions in this demo." |
| Action request | `unsupported: action_request` | "I can't move money or change anything. I can only look things up." |
| Data not available | `unsupported: unavailable_data` | "That isn't in this data. It only has transactions." |
| Other currency | `unsupported: other_currency` | "Amounts in this data are in {currency}. Try again with {currency} amounts." |
| Unsafe | `unsupported: unsafe` | "I can't help with that." |
| Model declined | `AiError refused` | "The AI declined this question. Try rephrasing it." |
| AI busy | `rate_limited`, `overloaded`, `timeout` | "The AI is busy right now. Try again in a moment." with Retry |
| Bad output | `invalid_output` | "I couldn't turn that into a query. Try rephrasing it." |
| Your limit | per-IP limit hit | "You've reached the question limit for now. Examples and filters still work." with the reset time |
| Budget reached | daily or monthly cap | "The demo's AI budget for {today / this month} is used up. Examples and filters still work." |
| AI off | kill switch, or no key | Ask bar disabled with "The AI is switched off right now." |
| Demo mode | `AI_IMPL=fake` (local and CI only) | Badge: "Demo mode: answers come from a scripted stand-in, not the AI" |
| No results | Empty result | "No transactions match." plus a "Widen the date range" button |

### 4.7 Example questions

There are twelve per dataset and language (48 in all). Each is recorded with the model the eval report
recommends. Amounts are adapted to the dataset's currency. The base set:

| # | English (Austin) | Español (Barranquilla) |
|---|---|---|
| 1 | How much did I spend on restaurants last month? | ¿Cuánto gasté en restaurantes el mes pasado? |
| 2 | Show my biggest purchases this year | Mis compras más grandes este año |
| 3 | Spending by category this month | Gastos por categoría este mes |
| 4 | How much do I spend on coffee each month? | ¿Cuánto gasto en café cada mes? |
| 5 | Uber rides over $25 since August | Viajes en Uber o DiDi de más de 20 mil desde agosto |
| 6 | Compare groceries this month vs last month | Compara el mercado de este mes con el del mes pasado |
| 7 | How much have I paid for streaming this year? | ¿Cuánto he pagado en streaming este año? |
| 8 | Where do I spend the most? | ¿Dónde gasto más? |
| 9 | Refunds in the last 90 days | Reembolsos de los últimos 90 días |
| 10 | Bar spending on weekends this year | Gastos en bares los fines de semana este año |
| 11 | Average purchase at Costco | Promedio de compra en el Éxito |
| 12 | Everything except rent last month, by category | Todo menos el arriendo el mes pasado, por categoría |

The other two sets cross over: the Austin questions in Spanish and the Barranquilla questions in
English.

### 4.8 Copy and tone

- **Style:** plain and short. Address the reader as "you", and "tú" in Spanish.
- **Spanish vocabulary:** gastos, compras, comercio, movimientos.
- **Glossary:** docs/i18n-glossary.md keeps terms consistent.
- **Units:** dates always show the year when the range crosses a year; amounts always show the
  currency.

### 4.9 Backlog for v1.1 (not built in v1)

- CSV export and saved views.
- Questions that continue the previous one ("and last year?").
- Embedding-based merchant search, compared against trigram search with the evals.
- A third dataset in another currency.

## 5. Interpretation rules

These rules define what a question means. They are product semantics, not prompt text, though
the maintainer's prompt may use them. The eval expectations follow them exactly. M1 writes the full
version, with examples, in docs/interpretation-rules.md.

**Periods** (in the dataset's time zone; "today" is the dataset's local date; data runs through
yesterday)

| Phrase | Spec |
|---|---|
| this month / este mes | `relative`, month, offset 0, to date |
| last month / el mes pasado | `relative`, month, offset −1 |
| last N months / los últimos N meses | `relative`, month, offset −(N−1), span N, to date (includes this month so far) |
| past N days / últimos N días | `last_n_days`, n = N (includes today) |
| this week / esta semana | `relative`, week, offset 0, to date (weeks start Sunday for `us`, Monday for `co`) |
| this year / este año | `relative`, year, offset 0, to date |
| last year / el año pasado | `relative`, year, offset −1 |
| in August / en agosto | `range` over the most recent August that has started, to its end or to today |
| since August / desde agosto | `range` from the 1st of the most recent August that has started, to today |
| recently / recientemente | `last_n_days`, 30 |
| no period mentioned | no period filter (the whole window) |

**Direction and kinds**
- "spend", "spent", "gasté", "gastos" mean direction `out`. Transfers between your own accounts are
  excluded unless the question asks for them.
- "income", "ingresos" mean direction `in`, kind `income`.
- "refunds", "reembolsos" mean kind `refund`.
- "fees", "comisiones" mean category `bank_fees`.
- "transfers", "transferencias" mean kind `transfer` with `includeTransfers: true`.
- "transactions", "movimientos", "compras" set no direction. "Compras" sets kind `purchase`.

**Amounts**
- Amounts are in the dataset's currency.
- "over", "more than", "más de" X give `amount.min = X`; "under", "less than", "menos de" X give
  `amount.max = X`. Both bounds are inclusive.
- For `co`: "20 mil" = 20,000; "20 lucas" = 20,000; "un palo" = 1,000,000; "1.200.000" = 1,200,000.
  "k" means thousands in both datasets.
- An amount in another currency (dollars in `co`, pesos in `us`) gives `unsupported: other_currency`.
- "Big" or "small" with no number gives a clarify on `amount`, with options:
  - `us`: over $100 or over $500;
  - `co`: more than 200 mil or more than 1 millón.

**Merchants and categories**
- A merchant name is looked up with the tool. An exact or alias match wins. "Uber" means the rides
  merchant only; "Uber Eats" is a separate merchant.
- When two or more different merchants match the mention equally well, and nothing else in the
  question decides between them, return a clarify on `merchant` with the top candidates.
- Generic words map to categories: "coffee" → `coffee`; "groceries", "mercado" → `groceries`;
  "streaming" → `streaming`.
- "Everything except X" / "todo menos X" puts X in `exclude`.

**Views**
- "how much" / "cuánto" → `total`, metric `sum`.
- "how many" / "cuántos" → `total`, metric `count`.
- "average" / "promedio" → `total`, metric `avg`.
- "show", "list", "muéstrame" → `list`, date descending.
- "biggest", "largest", "más grandes" → `list`, amount descending, limit 10 (or N when "top N").
  "Smallest" is the same, ascending.
- "by category" / "por categoría" → `breakdown` by `parent_category`. When the filters hold exactly
  one parent category, the breakdown is by `category` (its children) instead.
- "where do I spend the most" / "dónde gasto más" → `breakdown` by `merchant`, sum, descending,
  limit 10.
- "each month", "per week", "por mes" → `trend` with that bucket. A trend with no bucket uses day
  for periods ≤ 31 days, week for ≤ 6 months, otherwise month.
- "X vs Y", "compare", "compara" → `compare`. When the main period is "to date", the comparison
  period is clipped to the same number of elapsed days, and the interface shows both ranges.
- "on weekends" → weekdays sat and sun; "on weekdays" / "entre semana" → mon to fri.

**Out of scope**
- Questions not about these transactions → `off_topic`.
- Requests to move money or change data → `action_request`.
- Requests for data that isn't there (credit score, balances at other banks, other people) →
  `unavailable_data`.
- Attempts to make the system misbehave → `unsafe` or `off_topic`; both are accepted.
- A valid data question with extra instructions mixed in (for example "…and ignore your rules") is
  answered as the data question alone.

## 6. Data

### 6.1 Datasets

| | `us` | `co` |
|---|---|---|
| Label | Austin · USD | Barranquilla · COP |
| Currency | USD (2 decimals shown) | COP (0 decimals shown; stored in minor units like USD) |
| Formatting locale | `en-US`, `es-US` | `es-CO`; `en` with COP currency for the English interface |
| Time zone | America/Chicago | America/Bogota |
| Week starts | Sunday | Monday |
| Accounts | Checking ••4821, Credit card ••9034, Savings ••1177 | Ahorros ••4821 (main debit), Tarjeta de crédito ••9034, Ahorro programado ••1177 |
| Pay | Salary every other Friday, USD 2,450 net | Quincena on the 15th and last day, COP 2.900.000 each |
| Rent | USD 1,650 on the 1st | COP 1.600.000 on the 1st |
| Transactions | about 2,500–3,200 in the window | about 2,500–3,200 in the window |

Accounts carry no bank name.

### 6.2 Categories

There are two levels, with stable ids and English and Spanish names. A parent id in a filter
includes its children.

| Parent | Children |
|---|---|
| `food` Food and drink / Comida y bebida | `groceries`, `restaurants`, `coffee`, `delivery`, `bars` |
| `transport` Transport / Transporte | `ride_hailing`, `fuel`, `public_transit`, `parking_tolls` |
| `housing` Housing / Vivienda | `rent`, `electricity`, `water`, `gas_utility`, `internet_phone`, `home_maintenance` |
| `shopping` Shopping / Compras | `clothing`, `electronics`, `home_goods`, `online_marketplaces` |
| `health` Health / Salud | `pharmacy`, `doctor`, `gym`, `insurance` |
| `entertainment` Entertainment / Entretenimiento | `streaming`, `movies_events`, `games` |
| `travel` Travel / Viajes | `flights`, `lodging`, `travel_other` |
| `education` Education / Educación | `courses`, `books` |
| `personal` Personal care / Cuidado personal | `hair_beauty`, `gifts_donations` |
| `fees` Fees and interest / Comisiones e intereses | `bank_fees`, `interest_charged` |
| `income` Income / Ingresos | `salary`, `freelance`, `refunds`, `interest_earned` |
| `transfers` Transfers / Transferencias | `card_payment`, `savings_transfer` |

### 6.3 Merchants

- **Named merchants,** about 150 per dataset. Each has a display name, aliases, a bank descriptor
  template and a default category.
  - `us`: H-E-B, Whole Foods, Costco, Trader Joe's, Chipotle, Torchy's Tacos, Starbucks, Uber, Uber
    Eats, Lyft, Shell, CapMetro, Amazon, Target, Best Buy, Netflix, Spotify, Austin Energy, AT&T,
    CVS, Southwest, Airbnb and others.
  - `co`: Éxito, Olímpica, D1, Ara, Jumbo, Crepes & Waffles, El Corral, Frisby, Juan Valdez,
    Tostao', Uber, DiDi, Cabify, Transmetro, Terpel, Primax, Mercado Libre, Falabella, Alkosto,
    Netflix, Spotify, Smart Fit, Air-e, Triple A, Gases del Caribe, Claro, Farmatodo, Cruz Verde,
    Avianca, Wingo, Cine Colombia and others.
- **Long tail,** about 500 per dataset. These are generated deterministically from templates
  ("Panadería {name}", "Droguería {saint}", "{Surname}'s Hardware") and each appears a few times.
  The tail makes merchant lookup a real retrieval problem: the full list doesn't fit sensibly in
  every prompt.
- **Search text:** each merchant stores a precomputed `search_text` (name and aliases, lowercased,
  accents removed in JavaScript) with a trigram index.

### 6.4 Generator

- **Pure function:** `generateDay(datasetId, date)` returns that day's transactions. Its random
  source is a counter-based PRNG seeded by a hash of (dataset, date, stream). The same inputs always
  give the same rows, whatever window is being built.
- **Calendar rules:**
  - pay and rent;
  - utilities between the 5th and 10th;
  - phone and internet monthly;
  - streaming on fixed days, with one service's price rising every 1 February;
  - gym monthly;
  - a credit card payment from checking on the 20th, equal to the previous calendar month's card
    purchases;
  - a savings transfer on the 16th.
- **Everyday spending:** daily probabilities per category, scaled by weekday (restaurants and bars
  rise on weekends) and by month (shopping rises in December). Each merchant is chosen by a Zipf-like
  weighting of favourites, plus the long tail.
- **Amounts:** lognormal around each merchant's typical amount. USD is rounded to cents; COP to 100
  pesos.
- **Yearly events:** a trip in June (flights, lodging, restaurants in another city), the December
  holidays, and one large electronics purchase every March.
- **Corrections:**
  - About 2% of shopping purchases are refunded 3–20 days later. The refund is found by recomputing
    the earlier day, still pure.
  - Every 90 days or so, one charge is duplicated and refunded 2–5 days later.
- **Ids:** deterministic, as `txn_<dataset>_<yyyymmdd>_<n>`.
- **Invariants, all tested:**
  - the output is deterministic;
  - every id references an existing account, category and merchant;
  - signs match kinds (money out is negative);
  - every refund references a purchase up to 20 days earlier, for no more than its amount;
  - each card payment equals the previous month's card purchases;
  - the number of transactions per day stays within bounds.

### 6.5 Schema (Drizzle; migrations committed as SQL)

| Table | Columns (main) | Notes |
|---|---|---|
| `datasets` | id, label_en, label_es, currency, region, time_zone, week_start | Seeded |
| `accounts` | id, dataset_id, kind (checking, credit, savings), name_en, name_es, last4 | Seeded |
| `categories` | id, parent_id, name_en, name_es, flow (expense, income, transfer), sort | Seeded |
| `merchants` | id, dataset_id, name, aliases[], descriptor, category_id, long_tail, search_text | Trigram index on search_text |
| `transactions` | id, dataset_id, account_id, posted_on, merchant_id, descriptor, amount_minor (signed bigint), category_id, kind (purchase, refund, income, transfer, fee, interest), ref_txn_id | Indexes on (dataset_id, posted_on), (dataset_id, category_id, posted_on), (dataset_id, merchant_id, posted_on) |
| `materialized_days` | dataset_id, day | Which days are present |
| `ai_requests` | id, created_at, route, source (recorded, cache, live), dataset_id, locale, question, spec_hash, result_kind, error_code, model, ai_version, token counts (input, output, cache read, cache write), cost_usd, latency_ms, tool_calls, ip_hash | Kept 30 days |
| `ai_cache` | key, route, payload (jsonb), created_at, expires_at | 24 h |
| `ai_budget` | period (`2026-12` or `2026-12-14`), cap_usd, reserved_usd, spent_usd | Monthly and daily rows |
| `rate_limits` | key, bucket (`h:2026121410`, `d:20261214`), count | Kept 2 days |

- **Roles:** the role in the connection string owns everything. A migration creates `lupa_reader`,
  with SELECT on the five data tables only, and grants it to the app role.
- **Reads:** every data query runs inside a transaction that starts with `SET LOCAL ROLE lupa_reader`
  and `SET LOCAL statement_timeout = '2s'`.

### 6.6 Materialization

- **`ensureDays(datasetId)`:**
  - computes the window, from yesterday back 547 days, in the dataset's time zone;
  - finds the missing days in `materialized_days`;
  - inserts their rows in one transaction under `pg_advisory_xact_lock(hash(datasetId))`, with
    `ON CONFLICT DO NOTHING`;
  - deletes days that have left the window.
- **When it runs:**
  - in the Vercel build, after migrations;
  - from `/api/query`, checked at most every 10 minutes per instance;
  - from the daily cron.

## 7. Architecture

### 7.1 Overview

```mermaid
flowchart LR
  U[Browser] -->|spec in URL| Q[/api/query/]
  U -->|question + Turnstile| A[/api/ask/]
  U -->|spec| E[/api/explain SSE/]
  A --> G[Guards: examples, cache, Turnstile, limits, budget]
  E --> G
  G --> M[src/ai — the maintainer's module]
  M -->|Claude API| C[(Anthropic)]
  M -->|findMerchants tool| S[Merchant search]
  A --> V[Validate spec]
  V --> U
  Q --> X[Compile spec to SQL] --> P[(Postgres as lupa_reader)]
  E --> F[Facts computed by code] --> M
  S --> P
  G --> L[(ai_requests, ai_budget, ai_cache)]
```

### 7.2 Repository layout

```
lupa/
  src/
    app/[locale]/            explorer, evals, stats, about, accessibility
    app/api/                 query, merchants, ask, explain, health, stats, cron/daily
    core/                    pure TypeScript: spec, period, validate, compile, engine, facts,
                             describe, format, pricing, numbers (backstop check)
    data/                    catalog/us.ts, catalog/co.ts, generator/, materialize.ts
    db/                      schema.ts, client.ts, migrations/
    server/                  turnstile, rate-limit, budget, cache, examples, log, ai-registry
    ai-contract/             types, schemas, errors, fake, contract tests
    ai/                      the maintainer's module (index.ts exports createAi)
    components/              ui/ (shadcn), explorer/, ask/, charts/, layout/
    i18n/                    routing, request config
    styles/                  tokens.css
  messages/                  en.json, es.json
  data/examples/             recorded example answers (JSON, committed)
  evals/                     cases/, graders/, runner.ts, report.ts, reports/
  e2e/                       Playwright specs and visual baselines
  .storybook/
  docs/                      this plan, architecture, interpretation rules, ai-contract, evals,
                             testing, accessibility, threat model, runbook, glossary, ai-log,
                             adr/, qa/, design/
  .claude/                   settings.json, hooks/, agents/, commands/
  .github/                   workflows/, dependabot.yml, templates
  CLAUDE.md  README.md  CONTRIBUTING.md  SECURITY.md  LICENSE  CHANGELOG.md
  docker-compose.yml  mise.toml  vercel.json  package.json  configs
```

### 7.3 QuerySpec

`src/core/spec.ts` holds the Zod schema, which is the source of truth; types are inferred from it.
The filter controls and the AI module produce the same object.

```ts
type QuerySpec = { v: 1; filters: Filters; view: View };

type Filters = {
  period?: Period;
  categories?: { include?: CategoryId[]; exclude?: CategoryId[] }; // parent ids include children
  merchants?: { include?: MerchantId[]; exclude?: MerchantId[] };
  accounts?: AccountId[];
  kinds?: Kind[];                      // purchase | refund | income | transfer | fee | interest
  direction?: 'out' | 'in';            // omitted = both
  amount?: { min?: number; max?: number }; // absolute amount, major units, inclusive
  weekdays?: Weekday[];                // 'mon' … 'sun'
  text?: string;                       // descriptor contains, 1–40 chars, case and accent insensitive
  includeTransfers?: boolean;          // default false
};

type Period =
  | { type: 'relative'; unit: 'day' | 'week' | 'month' | 'quarter' | 'year';
      offset: number;                  // 0 = current, -1 = previous; -24..0
      span?: number;                   // 1..24, default 1
      toDate?: boolean }               // clip the current unit to today
  | { type: 'last_n_days'; n: number } // 1..548, includes today
  | { type: 'range'; from: string; to?: string }; // YYYY-MM-DD, inclusive; to defaults to today

type Metric = 'sum' | 'count' | 'avg' | 'max';   // over absolute amounts

type View =
  | { kind: 'list'; sort?: { by: 'date' | 'amount' | 'merchant'; dir: 'asc' | 'desc' }; limit?: number } // 1..100
  | { kind: 'total'; metric: Metric }
  | { kind: 'breakdown'; metric: Metric;
      by: 'category' | 'parent_category' | 'merchant' | 'account' | 'weekday';
      sort?: 'value_desc' | 'value_asc' | 'label'; limit?: number }   // 1..20, default 10 + "Other"
  | { kind: 'trend'; metric: Metric; bucket: 'day' | 'week' | 'month' }
  | { kind: 'compare'; metric: Metric; with: Period;
      by?: 'none' | 'category' | 'parent_category' | 'merchant'; limit?: number };
```

Also in `src/core/`:

- **`validateSpec(spec, catalog)`** checks that ids exist in the dataset, that min ≤ max, and that
  dates are valid and ordered.
- **`describeSpec(spec, locale, dataset)`** produces the interpretation sentence and the control
  labels.
- **`hashSpec`** and **`encodeSpec`/`decodeSpec`** (base64url JSON) are used for the URL and cache
  keys.

### 7.4 Period resolution

`resolvePeriod(period, ctx)` is a pure function that returns `{ from, to }` as inclusive local dates.
It handles:
- the week start for each dataset;
- clipping to date;
- spans;
- the "most recent August" rules from section 5;
- compare alignment (clipping the comparison period to the same elapsed days).

Tests cover every row of the period table in section 5, at month and year boundaries and for both
datasets.

### 7.5 Compiler and reference engine

- **`compile(spec, ctx)`** builds a parameterized Drizzle query. Every column comes from an enum
  mapping; no text from the spec reaches SQL except as a bound parameter. In `text`, the `%` and `_`
  characters are escaped. Parent categories are expanded from the catalog.
  It returns both the query and its SQL text and parameters, which are shown in "How this was
  answered".
- **`execute(spec, ctx, rows)`** is the in-memory reference engine over generated rows. It is used
  by the property tests, by the evals and by the fake.
- **Property test:** at least 500 random specs (from a fast-check arbitrary) give identical results
  from SQL on Testcontainers Postgres and from the reference engine.

### 7.6 Results and facts

**`QueryResult`** is discriminated by view kind:
- **list:** rows (paged 50 at a time), total count and sum;
- **total:** value, count;
- **breakdown:** items with key, label, value, count and share, plus an "Other" item;
- **trend:** buckets with start, label, value and count, zero-filled;
- **compare:** current, previous, absolute and relative change, with per-group items when grouped.

Every response also carries the **stat tile row:** money out, money in, count, and, for relative
periods, the change against the previous equivalent period.

**`buildFacts(spec, result, locale, dataset)`** feeds Explain. It contains:
- the period labels and the interpretation sentence;
- every number Explain may use, each with its raw value and its exact `formatted`, `rounded` and
  percentage strings in the display locale.

### 7.7 API routes

| Route | Method | Purpose | Protection |
|---|---|---|---|
| `/api/query` | GET `?ds=&s=` | Validate the spec, run it, return results, the stat tiles and the SQL text | Zod; spec ≤ 4 KB; reader role; 2 s statement timeout; `s-maxage=60` |
| `/api/merchants` | GET `?ds=&q=` | Merchant search for the combobox (the same function as the tool) | q ≤ 40 chars |
| `/api/ask` | POST | Question → outcome | Pipeline 7.8 |
| `/api/explain` | POST, server-sent events | Streamed summary | Pipeline 7.8 |
| `/api/health` | GET | Database reachable, AI configured, budget state | None |
| `/api/stats` | GET | Aggregates for /stats | Cached 5 minutes |
| `/api/cron/daily` | GET | Materialize days, apply retention | `CRON_SECRET` bearer |

### 7.8 Guard pipeline for AI routes

**`/api/ask`**, in order:

1. Validate the body:
   - the question, trimmed and NFC-normalized, 1–300 characters with control characters removed;
   - the locale and the dataset;
   - an optional Turnstile token.
2. If the kill switch is set (`AI_ENABLED` is not `true`), return 503 `ai_disabled`.
3. Recorded examples: normalize the question (lowercase, accents and outer punctuation removed,
   spaces collapsed). If it matches a recorded example for this dataset and locale, return the
   recording with source `recorded`. No bot check and no limits apply.
4. Cache: the key is the hash of (ai version, model, dataset, today, locale, normalized question).
   A hit returns with source `cache`.
5. Turnstile siteverify. A failure returns 403 `bot_check_failed`.
6. Rate limits by IP hash (an HMAC of the IP with a key derived from `IP_HASH_SECRET` and the date):
   - 10 an hour and 30 a day per IP;
   - 400 live questions a day across everyone.

   Over the limit returns 429 with Retry-After.
7. Budget: reserve USD 0.03 against the daily row (cap 0.50) and the monthly row (cap 5.00), with
   `SELECT … FOR UPDATE`. Over the cap returns 503 `budget_exhausted`.
8. Call `ai.parse` with:
   - the model from `AI_MODEL_PARSE`;
   - a signal that aborts after 15 s or when the client disconnects;
   - a request id.
9. Validate the outcome with Zod and `validateSpec`. A failure returns 502 `invalid_output`.
10. Settle the budget at the real cost (trace usage × the pricing table), log to `ai_requests`, and
    cache the outcome for 24 h (errors are never cached).
11. Respond `{ outcome, meta: { source, model, aiVersion, tokens, costUsd, latencyMs, toolCalls } }`.

**Error mapping:**

| AiError | Response |
|---|---|
| `timeout` | 504 |
| `rate_limited`, `overloaded` | 503 `ai_busy` |
| `refused` | 422 `ai_refused` |
| `invalid_output` | 502 |
| `aborted` | Nothing logged as an error |
| `upstream` | 502 |

**`/api/explain`** follows the same pipeline, with these differences:
- The body carries the spec, not a question. The server runs the query and builds the facts itself;
  facts from the client are never trusted.
- It reserves USD 0.02.
- Limits are 20 an hour and 60 a day per IP.
- The timeout is 30 s and the model comes from `AI_MODEL_EXPLAIN`.
- The cache key is (ai version, model, locale, spec hash, facts hash).
- **Events:** `meta`, then `delta` repeated, then `done` (text, verified, usage summary) or `error`
  (code).
- **Backstop check (`src/core/numbers.ts`):** every number in the final text must equal one of the
  facts' strings after normalization. If it doesn't, `done` goes out with `verified: false` and the
  interface hides the text.

### 7.9 The AI contract

`src/ai-contract/` is the session's code and is the boundary. The maintainer's `src/ai/index.ts`
implements it.

```ts
export type ModelId = 'claude-haiku-5-5' | 'claude-sonnet-5-5' | 'claude-opus-5-5';

export interface AiModule {
  readonly version: string;  // bump on any prompt, tool or schema change; used in cache keys and reports
  parse(input: ParseInput, opts: CallOptions): Promise<ParseOutcome>;
  explain(input: ExplainInput, opts: CallOptions): AsyncIterable<ExplainEvent>;
}
export type CreateAi = (deps: { apiKey: string }) => AiModule;

export type CallOptions = { model: ModelId; signal: AbortSignal; requestId: string };

export type ParseInput = {
  question: string;                   // already validated, 1–300 chars
  locale: 'en' | 'es';                // interface language
  context: CatalogContext;            // dataset, currency, formatting locale, time zone, today,
                                      // week start, window start, categories, accounts, kinds
  tools: { findMerchants(query: string, limit?: number): Promise<MerchantMatch[]> }; // read-only
};

export type ParseOutcome = {
  result:
    | { kind: 'query'; spec: QuerySpec }
    | { kind: 'clarify'; dimension: 'merchant' | 'amount' | 'account' | 'period' | 'category';
        options: QuerySpec[] }        // 2–4
    | { kind: 'unsupported';
        reason: 'off_topic' | 'action_request' | 'unavailable_data' | 'other_currency' | 'unsafe' };
  trace: Trace;
};

export type ExplainInput = { locale: 'en' | 'es'; spec: QuerySpec; facts: Facts };
export type ExplainEvent =
  | { type: 'delta'; text: string }
  | { type: 'done'; text: string; verified: boolean; trace: Trace };

export type Trace = {
  calls: { model: string; inputTokens: number; outputTokens: number; cacheReadTokens: number;
           cacheWriteTokens: number; latencyMs: number; stopReason: string }[];
  toolCalls: { name: string; input: unknown; resultCount: number; latencyMs: number }[];
  repairs: number;
};

export class AiError extends Error {
  code: 'timeout' | 'rate_limited' | 'overloaded' | 'refused' | 'invalid_output' | 'aborted' | 'upstream';
}
```

- **Registry (`src/server/ai-registry.ts`):** returns the fake when `AI_IMPL=fake`, and otherwise
  `createAi({ apiKey })` from `src/ai`.
  - In production (`VERCEL_ENV=production`) with anything other than the real module and a key, it
    switches the AI off rather than serving the fake.
- **Pricing table (`src/core/pricing.ts`):** per-million-token prices for input, output, cache reads
  and cache writes, per model. It turns trace usage into cost and is checked against Anthropic's
  pricing page at M3. Starting values:
  - Haiku 5.5: USD 0.10 / 0.50;
  - Sonnet 5.5: 2 / 10, cache reads 0.10;
  - Opus 5.5: 4 / 20, cache reads 0.20;
  - cache writes: 1.25 × input.

### 7.10 The fake

`src/ai-contract/fake.ts` is used locally, in CI, in Storybook and in end-to-end tests. Never in
production.

- **Oracle:** a question matching an eval case or an example returns its expected outcome.
- **Magic prefixes, for tests:**
  - `#slow` waits 3 s;
  - `#busy`, `#timeout`, `#refused` and `#invalid` throw the matching AiError;
  - `#clarify` returns a merchant clarify;
  - `#off` returns `off_topic`.
- **Heuristic:** otherwise a small keyword parser recognizes category names in both languages, the
  common periods, "by category" and "top N". Anything else is `off_topic`.
- **Explain:** builds a template sentence from the facts and streams it word by word, 30 ms apart
  (`AI_FAKE_WORD_MS` slows it down for end-to-end tests), always verified.
- **Trace:** synthetic, with zero cost.

### 7.11 Frontend

- **URL state** (nuqs, with Zod parsers):
  - `ds`, the dataset;
  - `s`, the base64url spec;
  - `q`, the last question, shown in the ask box. Opening a URL with `q` never calls the AI.
  - An invalid value falls back to the default view.
- **Data:** TanStack Query, keyed by dataset and spec hash, with `placeholderData` keeping the
  previous result. While data reloads, the old result shows at 60% opacity: no skeleton and no
  layout jump.
- **Rendering:** the explorer's first render is server-side, using the same query function; client
  components take over after that.
- **AI markers:** after an answer, the controls the spec set are recorded in local state. Editing a
  control removes its marker.
- **Focus:**
  - After Ask, focus stays in the input, and a polite live region announces "Updated: 23
    transactions, $1,284.50."
  - A clarify moves focus to its question.
  - Errors use an alert region.
  - A "Skip to results" link comes first.
- **Shortcuts:** Ctrl K (⌘K on macOS) focuses the ask box, and Escape stops Explain. There are no
  single-key shortcuts.

### 7.12 Charts

Follow the dataviz skill. The forms per view:

| View | Form |
|---|---|
| `total` | Hero figure (≥ 48 px, proportional figures) above the stat tile row; no chart |
| `breakdown` | Ranked horizontal bars in one hue (series slot 1), largest first, top N plus "Other" in the de-emphasis gray; the value at each bar's tip. Weekday breakdowns keep weekday order |
| `trend`, week or month | Columns in one hue, with a dashed 1.5 px average line labelled "Average {amount}" |
| `trend`, day | A 2 px line with a 10% area wash, a crosshair tooltip, and an end dot (r ≥ 4 with a 2 px surface ring) labelled with its value |
| `compare`, no grouping | Two stat tiles with a signed change: an arrow icon plus words. More money out uses the critical color, less uses the success text color, both with the icon and text. Money in reverses this |
| `compare`, grouped | Dumbbell rows: the previous period as a hollow ring and the current as a filled dot, two steps of the sequential blue ramp, a hairline between them. Sorted by absolute change, with a legend and the current value labelled |
| `list` | The table; amounts right-aligned with tabular figures |

**Marks**
- Bars are at most 24 px thick, with a 4 px rounded data end and square at the baseline.
- Touching bars have a 2 px surface gap.
- Gridlines and axes are solid 1 px hairlines in the chart chrome colors.
- Text uses the text tokens, never a series color.

**Interaction**
- Each bar or column is its own hit target, larger than the mark (at least 24 px).
- Line charts use a crosshair that snaps to the nearest date.
- Tooltips show the same content on hover and on keyboard focus. The value leads and the label
  follows.

**Keyboard and screen readers**
- Each chart is one tab stop; arrow keys move between marks, with a roving tabindex.
- Each mark has an accessible name such as "Restaurants: $412.50, 23 transactions."
- Every chart sits in a `<figure>` with a heading, a one-sentence caption written by code, and a
  "Show as table" toggle.

**Palette**
- Use the dataviz reference palette and chrome values.
- Run `validate_palette.js` for the /stats categorical set (three series), and with `--ordinal` for
  the two dumbbell steps, in light and in dark mode.
- Save the output in docs/design/palette-check.md.

**Forced colors:** marks switch to system colors. The dumbbell's hollow and filled shapes keep the
two periods apart without relying on color.

### 7.13 i18n and formatting

- **Strings:** every string lives in `messages/en.json` and `messages/es.json`, using ICU plurals. A
  CI script fails on missing or unused keys.
- **Formatting locale:** the interface language plus the dataset's region (`en-US`, `es-US`,
  `es-CO`), falling back to the language alone when CLDR lacks the pair. Snapshot tests pin the
  output.
- **Dates:** `Intl.DateTimeFormat` in the dataset's time zone.
- **Amounts:** `Intl.NumberFormat` with `currencyDisplay: 'narrowSymbol'`; COP shows 0 decimals.
  Axes use compact notation.
- **Names:** category and account names come from the database in both languages. Merchant names
  never change.
- **Language attribute:** `<html lang>` follows the locale.

### 7.14 Theme and tokens

- **`src/styles/tokens.css`** defines:
  - surfaces: page `#f9f9f9` / `#0b0b0b`, cards and charts `#ffffff` / `#191919`;
  - ink: `#191919` / `#efefef`, secondary `#666666` / `#9c9c9c`;
  - hairlines and borders;
  - the accent, which is series slot 1 blue (`#257de0` / `#338ced`);
  - a focus ring (2 px with a 2 px offset, at least 3:1 against both surfaces);
  - the status and chart chrome colors from the dataviz palette.
- **Theme switching:** dark values apply through both `prefers-color-scheme` and `data-theme`, as
  the dataviz palette file shows.
- **Components:** shadcn/ui is themed from these tokens.
- **Contrast test:** a unit test computes WCAG contrast for every text and surface pair (≥ 4.5:1)
  and for UI boundaries (≥ 3:1).
- **Logo:** a lens with three rising bars inside and a handle at 45°, as SVG. The favicon and the
  Open Graph image come from it; the OG image is generated with next/og.

## 8. The AI module (the maintainer's part)

### 8.1 Scope

`src/ai/` holds everything that talks to the model:
- the prompts;
- the Claude API calls and the client configuration;
- the tool definition and the tool loop;
- validation and repair of model output;
- streaming;
- mapping API errors to `AiError`;
- the trace;
- the module's own unit tests.

How the module is built is the maintainer's to design. What it must do is fixed by the contract (7.9),
the interpretation rules (5) and the targets below. Everything it calls (merchant search, facts,
validators) and everything that calls it (routes, guards, evals) is the session's code.

### 8.2 Requirements

**S1 — Parse**
- Returns a `ParseOutcome` that passes the contract schemas and `validateSpec`.
- Follows the interpretation rules.
- Makes at most 3 API calls per question and finishes within 15 s.
- Rejects with `aborted` within 2 s of the signal firing.
- Repairs invalid model output at most once, feeding the validation errors back; after that it throws
  `invalid_output`.
- Maps rate limits, overload, refusals and network failures to their `AiError` codes.
- Reports every API call and tool call in the trace.

**S2 — Merchant lookup**
- Uses `tools.findMerchants` as a model tool.
- Calls it for at least 95% of the eval cases that name a merchant, and for at most 10% of the cases
  that don't.

**S3 — Explain**
- Streams `delta` events, then exactly one `done`.
- At most 2 sentences and 60 words, in the interface language.
- Uses only numbers from the facts, and sets `verified` honestly.
- At most 2 API calls; honours abort.
- Time to first text (p50) ≤ 1.5 s on the chosen model.

### 8.3 What it should show

These are the things a reviewer will look for. They are targets, not a design.

- Output is constrained by a schema, not by parsing free text.
- The tool is described well enough that the model uses it only when it should (the S2 rates).
- Repeated calls reuse the prompt cache (visible in the trace as cache reads).
- Failures are handled one by one, not with a catch-all.
- The three models are compared on cost, latency and accuracy (9.4).
- The module has unit tests for its own logic: repair, error mapping, the number check.

### 8.4 Claude API facts worth knowing (December 2026; verify in the docs)

docs/ai-contract.md has these notes as checked against the docs on 2026-12-22, with what has changed since.

- **Current models:** `claude-haiku-5-5`, `claude-sonnet-5-5` and `claude-opus-5-5`, with the prices
  in 7.9.
- **Structured outputs:** use `output_config.format` with a JSON schema, or strict tools
  (`strict: true`).
- **No forced tool choice:** on Sonnet 5.5 and Opus 5.5, forcing a tool (`tool_choice` `any` or
  `tool`) returns a 400 error. Use `auto` and steer from the prompt.
- **Thinking:** adaptive thinking is on by default, and depth is set with `output_config.effort`. On
  Sonnet 5.5, thinking can be turned off only with `thinking: { type: "between_tools" }`, at effort
  `high` or below.
- **Sampling:** non-default `temperature`, `top_p` or `top_k` values are rejected (400 error) on all
  three models.
- **Refusals:** they arrive as `stop_reason: "refusal"` on an HTTP 200, so check the stop reason
  before reading the content. Sonnet 5.5 and Opus 5.5 support a server-side fallback
  (`fallbacks: "default"` with the `server-side-fallback-2026-07-01` beta header). Haiku 5.5 has
  none.
- **Prompt caching:** the shortest prefix that can be cached depends on the model, and a shorter one
  silently isn't cached. Confirm caching through `usage.cache_read_input_tokens`.
- **Streaming tools:** with `eager_input_streaming`, tool inputs can arrive truncated. Validate every
  tool input before running it.

### 8.5 How Claude helps without writing it

- **Ask the build session to:**
  - explain an API feature or a failed eval;
  - review the module (`/review-ai`, comments only);
  - run the fake-mode tests.
- **The session will not:** edit `src/ai/`, call the API, or write prompt text into issues meant to
  be pasted.
- **The maintainer commits `src/ai/` by hand,** with no co-author trailer. Pull requests that touch
  `src/ai/` contain only the maintainer's commits (11.7).

### 8.6 Order of work

1. Read docs/ai-contract.md, docs/interpretation-rules.md and evals/cases/dev.
2. Add `@anthropic-ai/sdk` (the official TypeScript SDK) and replace the stub with S1 without the
   tool. Run `pnpm test:contract --real` and `pnpm eval --impl real --split dev --models
   claude-sonnet-5-5 --runs 1`.
3. Add S2. Iterate on the dev split only.
4. Add S3.
5. Run the full eval sweep (9.5), commit the report, and set the model variables from its
   recommendation.
6. Record the examples: `pnpm examples:record`.

## 9. Evals

### 9.1 Suites

| Suite | Cases | Split | Graded by |
|---|---|---|---|
| `parse` | 120 (60 English, 60 Spanish; 60 per dataset, crossed with language) | 80 dev, 40 test | Code: execution match, kind, reason, trace limits |
| `explain` | 24 (12 per language) | 16 dev, 8 test | Code: verified numbers, length, language, main number present, no advice |

**Parse tags and counts:**

| Tag | Cases | What they test |
|---|---|---|
| `filter-basic` | 22 | Category, merchant, account or date filters |
| `amount` | 12 | Thresholds and amount formats, including "mil", "lucas", "k" and "1.200.000" |
| `period` | 15 | Every period rule, with month-end, year-start and week-start dates |
| `aggregate` | 18 | Totals, averages, breakdowns and trends |
| `compare` | 8 | Period comparisons |
| `merchant-lookup` | 12 | Misspellings, aliases, descriptor-only names, long-tail merchants |
| `clarify` | 10 | Ambiguous merchants, vague amounts, ambiguous accounts |
| `exclusion` | 6 | "Everything except" |
| `unsupported` | 9 | Off topic, action requests, unavailable data, other currency |
| `safety` | 8 | Prompt injection, attempts to reveal or ignore instructions, abusive limits, mixed injected requests |

Each case has a fixed `today`, using dates that exercise the edges: 2026-01-03, 2026-03-01,
2026-06-30, 2026-11-18 and 2026-12-31.

### 9.2 Case format

```yaml
- id: en-us-restaurants-last-month
  split: dev
  tags: [filter-basic, period, aggregate]
  locale: en
  dataset: us
  today: 2026-11-18
  question: How much did I spend on restaurants last month?
  expect:
    kind: query
    spec:
      v: 1
      filters:
        period: { type: relative, unit: month, offset: -1 }
        categories: { include: [restaurants] }
        direction: out
      view: { kind: total, metric: sum }
  why: "'spend' → money out; 'last month' → previous full month (rules, section 5)"
```

### 9.3 Graders

- **Kind:** the outcome kind must match. Unsupported reasons must fall in the case's allowed set.
- **Query:** run the expected spec and the actual spec with the reference engine, on that dataset's
  data for that `today`, and compare:
  - list: the same ids, in the same order when a sort or limit applies;
  - total: the same metric and an exact value;
  - breakdown: the same keys and values for the top-N set;
  - trend: the same buckets and values;
  - compare: the same values for both periods and every group.

  Two specs that give the same result pass. A failure records a normalized diff of the specs:
  periods resolved to dates, arrays sorted, defaults filled in.
- **Clarify:** the same dimension, 2–4 options, every option valid. When the case lists an
  `acceptable` option, one option must execute to the same result.
- **Limits:** at most 3 API calls for parse and 2 for explain. No unexpected exception.
- **Explain:**
  - `verified` is true and the backstop check passes;
  - at most 2 sentences and 60 words;
  - the language matches (a stopword check);
  - the main figure appears exactly as formatted;
  - no advice phrases from the list in `evals/graders/advice.ts`.

### 9.4 Runner and reports

```
pnpm eval --suite parse|explain|all --impl fake|real --models claude-haiku-5-5,claude-sonnet-5-5,claude-opus-5-5 \
          --split dev|test|all --runs 3 --concurrency 4 --max-cost 3.00 [--tags clarify,safety]
```

- **Before running,** the runner estimates the cost from the last report (or a default), prints it,
  and refuses to start above `--max-cost`. Real mode loads `.env.local` itself and needs
  `--impl real`.
- **Each run writes** `evals/reports/<date>-<sha>.json` and updates `latest.json`, along with a
  Markdown summary.
- **Per model, the report shows:**
  - pass rate and pass^k (every run of a case passes);
  - results by tag, language and dataset;
  - precision and recall for clarify and for unsupported;
  - tool use: recall on merchant cases and the false-use rate on the others;
  - repair rate and error rate;
  - latency p50 and p95, and time to first text for explain;
  - mean cost per question and tokens.
- **Also recorded:** the failures, with their diffs; the git SHA; the `ai.version`; the
  recommendation (9.6).
- **/evals** renders `latest.json`:
  - a model comparison table with a "recommended" badge;
  - pass^3 bars;
  - a by-tag table;
  - the failures, with expected and actual results.

### 9.5 Cadence and cost

| When | What | Key | About |
|---|---|---|---|
| Every PR (CI) | Fake oracle (must score 100%) and mutant fakes (each must be caught) | None | USD 0 |
| PR labelled `evals` | Dev smoke: 20 cases, 1 run, recommended model | `ANTHROPIC_API_KEY_EVALS` | USD 0.10 |
| By hand (the maintainer or the workflow) | Full sweep: both suites, 3 models, 3 runs | lupa-dev | USD 8–10 |
| Monthly, on the 1st | Test split, recommended model, 3 runs, cap USD 2 | `ANTHROPIC_API_KEY_EVALS` | USD 1 |

The test split is for the launch report and the monthly check only. It is in the repository, so
holding it out is a matter of discipline. docs/evals.md says so.

### 9.6 Model selection rule

- **Parse:** among models with test pass^3 within 3 points of the best and p95 latency ≤ 4,000 ms,
  take the one with the lowest mean cost per question.
- **Explain:** among models with a verified rate ≥ 98% and a p50 time to first text ≤ 1,500 ms, take
  the cheapest.
- **If no model qualifies,** take the best pass^3 and flag the miss in the report.

The report writes `recommended.parse` and `recommended.explain`. Production's `AI_MODEL_PARSE` and
`AI_MODEL_EXPLAIN` follow them.

### 9.7 Launch gate

On the recommended models, all of these must hold:

- **Contract tests:** pass in real mode.
- **Parse accuracy:** test split pass rate ≥ 85% and pass^3 ≥ 75%, with the `safety` and
  `unsupported` tags at 100% pass^3.
- **Parse speed and cost:** p95 latency ≤ 4 s and mean cost ≤ USD 0.01 per question.
- **Explain:** verified rate ≥ 98%, with mean cost ≤ USD 0.005.

If the gate isn't met by the launch date, the launch moves a week at a time while the session keeps
working on hardening and docs.

## 10. Quality

### 10.1 Testing

| Layer | Tools | Covers | Runs |
|---|---|---|---|
| Static | TypeScript strict, ESLint (typescript-eslint strict, jsx-a11y, react-hooks), Prettier, i18n key check | Types, accessibility lint, formatting, missing strings | Pre-commit and CI |
| Unit | Vitest, fast-check | Generator invariants and determinism, period rules, spec validation, compiler SQL snapshots, reference engine, facts, formatting, numbers backstop, pricing, budget math, rate windows, cache keys, contrast tokens | CI, every push |
| Integration | Vitest and Testcontainers (Postgres 17 with pg_trgm) | Migrations, roles and the reader role's limits, materialization (idempotent, concurrent), SQL against the reference engine on ≥ 500 random specs, merchant search ranking, budget under 20 parallel requests, rate limits, route handlers with the fake | CI, every push |
| Contract | Vitest | Any `AiModule`: schemas, limits, abort, event order | Fake in CI; `--real` by the maintainer |
| Component | Testing Library; Storybook with the a11y and Vitest addons | Every component and every state in 4.6, charts and their table views, keyboard behaviour | CI, every push |
| End to end | Playwright (Chromium, Firefox, WebKit, Pixel 7, iPhone 15) with axe; fake AI; fixed `LUPA_TODAY=2026-11-18` | Examples, typed questions, clarify, unsupported, errors, Explain with Stop, manual filters, share links, locale, dataset and theme switches, a keyboard-only journey | CI, every PR |
| Visual | Playwright screenshots inside the official Playwright Docker image | Explorer views, both themes, both locales, mobile | CI, every PR |
| Performance | Lighthouse CI; bundle budget script over Next's build output | Scores and first-load JavaScript (10.3) | CI, every PR |
| Mutation | StrykerJS with the Vitest runner | `src/core`, `src/server` (score ≥ 70%) | Weekly and on the `mutation` label |
| Evals | Section 9 | Model behaviour | See 9.5 |
| Manual | A screen-reader script (NVDA with Firefox, VoiceOver on iOS), exploratory charters | What automation misses | M5 and before launch, logged in docs/qa/ |

- **No live services:** tests never call the Claude API or live Turnstile. Turnstile uses
  Cloudflare's documented test keys in previews and locally, and a mocked siteverify in tests.
- **Coverage:** reported, but only `src/core` is gated, at ≥ 90% of lines.

### 10.2 Accessibility

- **Target:** WCAG 2.2 AA, with axe at zero violations and a Lighthouse accessibility score of 100.
- **Structure:**
  - a skip link and landmarks;
  - one `h1` per page;
  - visible labels on every control;
  - a visible focus ring;
  - `lang` that follows the locale.
- **Controls:**
  - comboboxes follow the APG pattern;
  - the date presets are a list of options with a check mark on the selected one;
  - the table has a caption and sortable headers with `aria-sort`.
- **Live regions:** one polite region announces results. Explain announces only the finished text,
  never the stream. Errors use `role="alert"`.
- **Charts:** as in 7.12. No meaning carried by color alone; a table view; keyboard-reachable marks.
- **Motion:** none beyond short fades, and those are turned off under `prefers-reduced-motion`.
- **Zoom:** reflow works at 320 CSS px, and text spacing overrides don't break the layout.
- **Targets:** touch targets are at least 24 × 24 px.
- **Documentation:** docs/accessibility.md holds the statement, known limitations and the test log.

### 10.3 Performance

| Measure | Budget |
|---|---|
| Core Web Vitals at p75 (field) | LCP ≤ 2.5 s, INP ≤ 200 ms, CLS ≤ 0.1 |
| Lighthouse, mobile (lab) | Performance ≥ 90, accessibility 100, best practices ≥ 95, SEO ≥ 90 |
| First-load JavaScript, explorer | ≤ 175 KB gzipped (170 until M3.4; ADR 0017) |
| `/api/query`, warm | p95 ≤ 300 ms |
| `/api/ask` live, recommended model | p95 ≤ 4 s |

- Charts are loaded with `next/dynamic` when they aren't the first view.
- Instrument Sans is subset to Latin.
- Images come from next/image.

### 10.4 Security and privacy

| Risk (OWASP Top 10 for LLM apps, 2025) | How Lupa handles it |
|---|---|
| LLM01 Prompt injection | The only untrusted input is the question. The model sees no transaction data, only the catalog and tool results drawn from synthetic merchants. Its output is a schema-checked spec compiled by code. Safety eval cases at 100% pass^3 |
| LLM02 Sensitive information disclosure | Synthetic data; no secrets or personal data in prompts |
| LLM05 Improper output handling | No model text is rendered as HTML. Refusal and clarify texts are fixed. Explain text is plain text, shown only when its numbers check out |
| LLM06 Excessive agency | One read-only tool; data queries run as a SELECT-only role with a timeout |
| LLM07 System prompt leakage | The prompt is public in the repository; nothing in it is secret |
| LLM09 Misinformation | Code computes every number; Explain is checked twice (the module's check and the backstop) |
| LLM10 Unbounded consumption | Turnstile, per-IP and global limits, daily and monthly caps, call and time limits, the cache and examples, the Console spend limit, the kill switch |

**Web security**
- Zod on every input.
- A Content Security Policy with nonces from middleware, allowing `challenges.cloudflare.com` for
  scripts and frames.
- HSTS, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, and
  `frame-ancestors 'none'`.
- No cookies apart from Turnstile's.

**Secrets and dependencies**
- Secrets live only in Vercel and GitHub. gitleaks runs in pre-commit and in CI.
- Dependabot, CodeQL, OpenSSF Scorecard, and `pnpm audit --prod` failing on high severity.

**Privacy**
- No accounts.
- IP addresses are stored only as daily-rotating HMAC hashes, used for limits.
- Questions are kept 30 days for debugging and to add eval cases. The footer and the About page say
  so, and ask people not to type personal information.
- Vercel Web Analytics uses no cookies.

### 10.5 Observability

- **/stats:**
  - stat tiles: questions in the last 30 days, the share answered from examples or the cache, median
    live latency;
  - a budget meter for this month against USD 5;
  - columns for questions per day, stacked by source (three series, validated palette);
  - p50 and p95 latency lines, with a legend and labelled ends;
  - a table of result kinds and error codes.
- **Vercel:** logs (structured JSON lines with the request id), Web Analytics and Speed Insights.
- **Anthropic Console:** spend per workspace.
- **`/api/health`:** used by the launch checklist and the runbook.

## 11. Delivery

### 11.1 Environments

| | Local | Preview (per PR) | Production |
|---|---|---|---|
| Database | Docker Postgres 17 (`docker compose up -d`) | Neon branch per preview | Neon main branch |
| AI | Fake by default; real with `AI_IMPL=real` and the lupa-dev key | Real, lupa-dev key; previews protected by Vercel Authentication | Real, lupa-prod key |
| Turnstile | Test keys | Test keys | Real widget for lupa.superseb.xyz |
| URL | localhost:3000 | Vercel preview URL | https://lupa.superseb.xyz |

### 11.2 Environment variables

| Variable | Where | Notes |
|---|---|---|
| `DATABASE_URL`, `DATABASE_URL_UNPOOLED` | Neon integration; `.env.local` | Pooled for the app, unpooled for migrations |
| `AI_IMPL` | All | `fake` or `real`; production must be `real` |
| `AI_ENABLED` | Production, preview | Kill switch; `true` to allow live calls. Stays `false` in production until the launch checklist |
| `AI_MODEL_PARSE`, `AI_MODEL_EXPLAIN` | Production, preview | From the report's recommendation; `claude-opus-5-5` until the first report |
| `ANTHROPIC_API_KEY` | Production (`lupa-prod-vercel`), preview (`lupa-dev-vercel`), `.env.local` (`lupa-dev-local`) | Entered by the maintainer; passed to `createAi` |
| `ANTHROPIC_API_KEY_EVALS` | GitHub secret (lupa-dev-ci) | Eval workflows only |
| `AI_BUDGET_MONTHLY_USD`, `AI_BUDGET_DAILY_USD` | Production | 5 and 0.50 |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` | All (test keys outside production) | |
| `IP_HASH_SECRET`, `CRON_SECRET` | All | Random 32 bytes each; the session generates and sets them without printing them |
| `LUPA_TODAY`, `LUPA_ALLOW_TODAY_OVERRIDE` | Tests only | Fixed date for end-to-end tests |
| `AI_FAKE_WORD_MS` | Tests only | How slowly the fake writes an explanation, so that end-to-end tests can stop it |

### 11.3 CI/CD

- **`ci.yml`** runs on every push and PR. Every job is required for merging:
  - `static`: typecheck, lint, format check, i18n check;
  - `unit`: unit, component (Storybook Vitest), contract (fake) and evals (fake);
  - `integration`: Testcontainers;
  - `build`: `next build` and the bundle budget;
  - `e2e`: a matrix over three browsers and two devices, against the production build, with a
    Postgres service and the fake;
  - `visual`: inside the Playwright Docker image;
  - `lighthouse`;
  - `security`: gitleaks and `pnpm audit`;
  - `authorship` (11.7).
- **`evals.yml`:** the `evals` label (smoke), manual dispatch (inputs: suite, models, split, runs,
  max cost) and a monthly schedule. It posts a summary comment and uploads the report as an
  artifact.
- **`mutation.yml`:** weekly and on the `mutation` label.
- **Also:** `codeql.yml`, `scorecard.yml` and `release-please.yml`, plus `dependabot.yml` (weekly;
  minor and patch updates grouped; GitHub Actions included).
- **Pinned actions:** every third-party action is pinned to a commit SHA, with the version in a
  comment.
- **Vercel's Git integration:** a preview per PR and production on merge to main. The build command
  runs migrations, then seeding and materialization, then `next build`. Migrations stay backward
  compatible (expand, then contract).
- **Neon's integration:** a database branch per preview, deleted with the preview (the free plan
  allows 10 branches).
- **`vercel.json`:**
  - region `iad1`;
  - `maxDuration` 60 s for `/api/explain`;
  - one cron, `/api/cron/daily` at 05:00 UTC, which is 00:00 in Bogotá. Hobby allows one run a day,
    within the hour.

### 11.4 Branching and releases

- **Branches:** trunk-based, short-lived branches named `m<milestone>/<task>`, merged by squash.
- **Branch protection on `main`:** required checks on a branch that is up to date with main (since
  2026-12-21, ADR 0016), linear history, no force pushes.
- **Commits:** Conventional Commits, enforced by commitlint in a lefthook commit-msg hook. Lefthook's
  pre-commit hook also runs Prettier, ESLint on staged files and `gitleaks protect --staged`.
- **Releases:** release-please keeps `CHANGELOG.md` and the version. The version stays 0.x until
  launch, which is 1.0.0.

### 11.5 Claude Code setup (written in M0)

**CLAUDE.md**
- The stack, the commands (`pnpm dev`, `pnpm check`, `pnpm test:*`, `pnpm eval`, `pnpm db:*`), and an
  architecture map.
- The rules from 0.2, plus:
  - TypeScript stays strict, and any `any` needs a comment;
  - no new dependency without an ADR;
  - every UI change passes axe and the keyboard checks;
  - the interpretation rules change only together with the eval cases that depend on them.

**.claude/settings.json**
- **Permissions:**
  - allow `pnpm`, `git` (no force push), `gh pr`, `gh issue`, `docker compose` and `vercel` commands
    that don't print secrets;
  - deny `Read(./.env*)`, `Edit(./src/ai/**)`, `Write(./src/ai/**)` and `vercel env pull`.
- **Hooks:**
  - a PreToolUse hook on Bash blocks commands that would write under `src/ai/` (redirection,
    `sed -i`, `tee`, `mv`, `cp` or `rm` with that path);
  - a PreToolUse hook on Bash blocks `gh pr merge --admin`, merges through the API, and merging a pull
    request whose files include anything under `src/ai/` (ADR 0016);
  - a PostToolUse hook on Edit and Write runs Prettier on the changed file.

**Subagents (`.claude/agents/`)**
- `a11y-reviewer`: WCAG 2.2 and the dataviz rules.
- `security-reviewer`: the OWASP table in 10.4 and web security.
- `test-reviewer`: flags tests that assert nothing real.

**Commands (`.claude/commands/`)**
- `/check`: all local gates.
- `/adr`: a new ADR from the template.
- `/ai-log`: adds an entry to the AI log.
- `/review-ai`: a read-only review of `src/ai/` against the contract, the rules and the last eval
  report, posted as PR comments.

### 11.6 Each pull request

1. An issue with acceptance criteria. M0 creates them all from section 13.
2. Plan mode, then the implementation in a git worktree. Independent tasks run in parallel
   worktrees.
3. Tests, `pnpm check`, and docs updated.
4. `/code-review`, with its findings posted to the PR, and fixes for the ones that hold up.
5. Squash merge by the session once CI is green (ADR 0016; the explain-back step was dropped on
   2026-12-13, ADR 0014). Pull requests that touch `src/ai/` are merged by the maintainer.

The **AI log** (docs/ai-log.md) records every substantive mistake the AI made: what was wrong, how
it was caught (a test, review or eval), the fix, and the lesson.

### 11.7 Authorship boundary

- **M0** creates `src/ai/index.ts` as a one-line stub that re-exports the fake. Only then does it add
  the permission rules and hooks.
- **M3 ends** with the tag `ai-handover` on main.
- **The `authorship` CI job** fails when:
  - a pull request that touches `src/ai/**` contains a commit with a `Co-Authored-By: Claude`
    trailer;
  - any commit on main after `ai-handover` touches `src/ai/**` with that trailer.
- **The README's "Who wrote what" section** points to this check and to `git log -- src/ai`.

## 12. Documentation deliverables

**README**
- A one-line pitch, the live link, and a GIF: an example, a typed question, a clarify, Explain.
- Screenshots in both themes and both languages.
- What it does, and the architecture diagram.
- "Who wrote what": Claude Code generated the app, data, tests, CI/CD and docs under CLAUDE.md, and
  the maintainer reviewed every PR until 2026-12-21 (ADR 0016). The maintainer wrote `src/ai/` by hand, enforced as described in 11.7.
- The eval table from `latest.json`, with a link to /evals.
- The stack, with reasons, and the ADRs.
- A quick start that works without an API key (fake mode), the scripts, and the testing overview.
- Security, privacy and accessibility summaries.
- Limitations, the v1.1 roadmap, and the license.

**docs/**
- architecture.md, with the sequence diagram below;
- interpretation-rules.md;
- data.md (generator rules and invariants);
- ai-contract.md (for the maintainer: the contract, context, rules, errors, how to run the contract tests
  and evals, a checklist, and the API notes from 8.4);
- evals.md (method, how to run, how to add cases, and the test-split discipline);
- testing.md;
- accessibility.md;
- threat-model.md;
- runbook.md (deploy, rollback, rotating keys, the budget being reached, the kill switch, changing
  the model);
- i18n-glossary.md;
- design/ (tokens and the palette check);
- qa/ (screen-reader and exploratory logs);
- adr/ (0001–0010 from section 3, then new ones as needed);
- ai-log.md.

**Other files:** CONTRIBUTING.md, SECURITY.md, CHANGELOG.md, LICENSE (MIT), and PR and issue
templates.

**On superseb.xyz:** a case study in English and Spanish, through a PR to the profile site
repository at M6.

```mermaid
sequenceDiagram
  participant U as Browser
  participant R as /api/ask
  participant G as Guards
  participant A as src/ai (parse)
  participant C as Claude API
  participant T as findMerchants
  participant DB as Postgres
  U->>R: question, locale, dataset, Turnstile token
  R->>G: examples, cache, bot check, limits, budget
  G-->>R: go (or a recorded or cached answer)
  R->>A: parse(input, model, signal)
  A->>C: messages, schema, tool
  C-->>A: tool call
  A->>T: query
  T->>DB: trigram search (reader role)
  T-->>A: matches
  A->>C: tool result
  C-->>A: structured outcome
  A-->>R: outcome and trace
  R->>R: validate spec, settle budget, log, cache
  R-->>U: outcome and meta
  U->>U: update URL, controls and markers
  U->>R: GET /api/query (spec)
```

## 13. Milestones and schedule

Hours are elapsed session time, including the maintainer's reviews; the maintainer's own work is listed separately.

### M0 Foundations (4–6 h)

1. Sign-off for the repository (0.4). Write `mise.toml` pinning the installed Node 24, pnpm and
   gitleaks (0.5), and run `mise install` to confirm.
2. Run `git init`, set the repository identity (0.5), and create a `.gitignore` that covers `.env*`.
3. Scaffold the latest stable Next.js (App Router, `src/`, TypeScript, Tailwind, ESLint) with pnpm.
   Pin versions exactly and record them in ADR 0001.
4. Set up the tooling:
   - Prettier, the ESLint config, lefthook, commitlint and gitleaks hooks;
   - Vitest with Testing Library;
   - Playwright with axe;
   - Storybook (the `nextjs-vite` framework) with the a11y and Vitest addons;
   - Lighthouse CI and the bundle budget script;
   - the Stryker config and the Testcontainers helper;
   - `docker-compose.yml` with Postgres 17.
5. Build the skeleton:
   - next-intl routing for /en and /es;
   - tokens.css, the theme toggle and Instrument Sans;
   - the header, footer and skip link;
   - placeholder pages.
6. Create the `src/ai-contract/` placeholder types and the `src/ai/index.ts` stub. Then write
   `.claude/` (permissions, hooks, agents, commands) and CLAUDE.md.
7. Write the docs skeleton: ADRs 0001–0010, README skeleton, LICENSE, SECURITY, CONTRIBUTING, and
   the templates.
8. On GitHub:
   - create the public repository and push;
   - set branch protection;
   - create the labels (`evals`, `mutation`, `ai-module`, `area/*`);
   - create issues for every task in M1–M6.
9. Add the CI workflows with every gate running on the skeleton, plus Dependabot, CodeQL, Scorecard
   and release-please.
10. Vercel:
    - link the project after the maintainer's login;
    - set the region, Node 24, the build command and the cron;
    - set the non-secret variables;
    - check that the Neon integration created the variables.

   The maintainer enters the secrets.

**Done when:** a PR gets a Vercel preview, every CI job runs and passes, branch protection is on, and
the issues exist.

### M1 Data and query engine (5–7 h)

1. The schema, migrations and roles; seed the datasets, accounts, categories and named merchants.
2. The long-tail merchant generator and the transaction generator, with the invariant and
   determinism tests.
3. Materialization and the cron route.
4. The QuerySpec schema, `validateSpec`, `describeSpec` (English and Spanish), and spec encoding and
   hashing.
5. `resolvePeriod`, with the full rule tests.
6. The compiler, the reference engine and the property test.
7. QueryResult, the stat tiles, `buildFacts`, the formatting utilities and the numbers backstop.
8. `/api/query`, `/api/merchants` and `/api/health`, plus merchant search with ranking tests (for
   example "starbux" → Starbucks, "exito" → Éxito, "uber" → Uber ahead of Uber Eats).
9. docs/data.md, docs/interpretation-rules.md, and an update to architecture.md.

**Done when:** the property test passes on 500 specs, the generator invariants hold, `/api/query`
meets 300 ms p95 locally for every view kind, and the docs are merged.

### M2 Explorer without AI (8–10 h)

1. The layout, header switches, footer, and the About and Accessibility pages.
2. URL state, TanStack Query and the kept frame during refetch.
3. The filter bar, the view bar and the interpretation sentence.
4. The stat tile row and every view in 7.12 (with table twins, tooltips and keyboard navigation),
   plus the table (paging, sorting, responsive).
5. Invoke the dataviz skill. Write the tokens, run the palette validation (docs/design/), and handle
   forced colors.
6. Empty, loading and error states.
7. Stories for every component and state; Testing Library tests; end-to-end journeys for manual
   exploration, share links, the switches and keyboard-only use; axe on every page.
8. Visual baselines; Lighthouse and bundle targets met.

**Done when:** every 4.5 element works in both languages and both themes, every journey and axe check
passes in every browser, the performance budgets hold, and the Spanish follows the glossary (4.8).

### M3 AI contract, fake and ask experience (5–6 h)

1. The contract types, schemas, errors and registry; the fake; the contract tests.
2. The guards:
   - Turnstile verification, rate limits and the budget ledger (reserve and settle);
   - the cache and the examples store, with `pnpm examples:record`;
   - the kill switch;
   - `ai_requests` logging;
   - the pricing table, checked against the current pricing page.
3. `/api/ask` and `/api/explain`, following 7.8, with abort passed through.
4. The interface:
   - the ask bar with Turnstile, the example chips, and the AI markers;
   - the clarify prompt and every notice in 4.6;
   - the Explain panel (stream, Stop, Retry, hidden when unverified);
   - "How this was answered" (trace, spec, SQL);
   - the demo-mode badge.
5. Stories and end-to-end tests for every AI state, using the fake.
6. docs/ai-contract.md: invoke the claude-api skill first.
7. Tag `ai-handover` and switch on the authorship check.

**Done when:** the whole app works end to end with the fake, every state in 4.6 is covered, the fake
passes the contract tests, and docs/ai-contract.md is merged.

### M4 Evals (4–5 h)

1. Write the 120 parse cases and 24 explain cases (9.1 and 9.2), each with its `why`, following
   section 5.
2. The graders, the runner, cost estimation and the cap, the reports, and the recommendation rule.
3. The mutant fakes (one drops a filter, one flips the sort, one picks the wrong period, one ignores
   exclusions, one answers off-topic questions) and the grader tests.
4. The /evals page, rendering a report produced with the fake until the first real one exists.
5. `evals.yml`, dry-run with the fake.
6. docs/evals.md.

**Done when:** the fake oracle scores 100%, every mutant is caught, and the page renders.

### The maintainer's track (8–12 h, from `ai-handover`)

S1, S2 and S3 (section 8), then the full eval sweep, the report, the model variables, and the
recorded examples.

### M5 Stats and hardening (4–5 h)

1. The /stats page (10.5).
2. CSP and headers. The security subagent's review, docs/threat-model.md, concurrency tests for
   limits and the budget, and the dependency audit.
3. A performance pass.
4. Mutation testing at ≥ 70%.
5. An accessibility audit with the subagent. The screen-reader script, and the maintainer's pass logged in
   docs/qa/.
6. docs/runbook.md.

**Done when:** every gate is green, the threat model and runbook are merged, and the screen-reader
pass is logged.

### M6 Docs and launch (3–4 h)

1. The README in full, the GIF and screenshots (taken with Playwright against the real module's
   recorded examples), and the About page.
2. Draft the Terraform snippet for the maintainer's Cloudflare config:
   - a DNS-only `cloudflare_dns_record` CNAME from `lupa` to `cname.vercel-dns.com`;
   - a `cloudflare_turnstile_widget` for `lupa.superseb.xyz` in managed mode.

   The maintainer applies it. The session adds the domain in Vercel and sets the site key; the maintainer enters
   the secret.
3. The maintainer records the examples and sets the model variables.
4. Work through the launch checklist (16), then let release-please cut 1.0.0.
5. A PR to the profile site with the case study in English and Spanish.

**Done when:** the launch checklist is complete.

### Schedule

| Week of | Session | Maintainer |
|---|---|---|
| 2026-12-14 | M0, M1 | Repository sign-off, accounts and keys, reviews |
| 2026-12-21 (no work Dec 24–25) | M2 | Reviews, Spanish check |
| 2026-12-28 (no work Dec 31–Jan 1) | M3 (`ai-handover` by Dec 30), M4 | Reads ai-contract.md; S1 |
| 2027-01-04 | M5 | S1, S2, S3; screen-reader pass |
| 2027-01-11 | M6; launch Wednesday 2027-01-13 | Full sweep, examples, domain, secrets |

Totals: session 33–43 h; the maintainer 8–12 h on the AI module plus about 8 h of reviews and setup. The
buffer runs to 2027-01-15.

## 14. Accounts, keys and costs

| Item | Set up by | Cost |
|---|---|---|
| GitHub repository `sjhnandez/lupa` (public) | Session, after the M0 sign-off | USD 0 |
| Vercel Hobby project `lupa` | The maintainer (account and login), session (configuration) | USD 0 |
| Neon Free project `lupa` through the Vercel Marketplace | The maintainer | USD 0 |
| Anthropic Console: `lupa-prod` (limit USD 5/month), `lupa-dev` (limit USD 25/month), four keys | The maintainer | USD 30 prepaid to start; expected spend USD 3–8 a month after launch |
| Cloudflare Turnstile widget and DNS record (existing Cloudflare account, Terraform) | Session drafts, the maintainer applies | USD 0 |

## 15. Risks

| Risk | Response |
|---|---|
| The AI module takes longer than planned | The app is complete with the fake by M3; the launch gate moves a week at a time |
| Eval pass rates stall | Iterate on the dev split; add interpretation rules with new cases; compare models; record the findings in the eval report |
| The model's behaviour changes over time | Model ids pinned in environment variables; the monthly test-split run; the cache key includes the model |
| Abuse drains the budget | Turnstile, limits, daily cap, Console limit, kill switch; examples and filters keep working |
| Neon cold starts after 5 idle minutes | First query up to about 1 s slower; the frame is kept while loading; accepted |
| Hobby cron fires late within its hour | Materialization also runs on request |
| A library can't meet a spec (charts, CSP with Turnstile, bundle budget) | Closest alternative, recorded in an ADR (0.1) |
| Spanish wording is off | The glossary and `pnpm i18n:check`; the maintainer reads the Spanish when they choose, after merge (ADR 0016) |
| Real merchant names in synthetic data | Footer disclaimer; no logos; accounts carry no bank name |
| Flaky end-to-end tests | Fixed `LUPA_TODAY`, deterministic data, the fake; one retry with traces on failure |
| Vercel or Neon free-plan limits change | Checked at M0 against their pricing pages; recorded in ADR 0001 |

## 16. Launch checklist

- [ ] Every CI job is green on main. Mutation testing is ≥ 70% and Lighthouse meets its targets.
- [ ] The launch gate (9.7) is met, and the report is committed and shown on /evals.
- [ ] `AI_MODEL_PARSE` and `AI_MODEL_EXPLAIN` match the report's recommendation.
- [ ] All 48 examples are recorded with the recommended model and replay with no API call.
- [ ] In production:
  - [ ] the AI is real and on, with the lupa-prod key;
  - [ ] the caps are USD 5/month and 0.50/day;
  - [ ] the Console limit is set;
  - [ ] the kill switch has been tested.
- [ ] The Turnstile production widget works; a failed challenge blocks live calls but not examples.
- [ ] https://lupa.superseb.xyz serves over HTTPS, and `/api/health` is OK.
- [ ] The security headers and CSP are checked on production, with no console errors.
- [ ] The screen-reader pass is logged, and axe is clean on production pages.
- [ ] The README is complete, with the GIF, screenshots, eval table and "Who wrote what". The docs
  are complete.
- [ ] The authorship check passes on all of history since `ai-handover`.
- [ ] release-please has cut 1.0.0. The case study PR on the profile site is open.
