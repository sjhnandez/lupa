# ADR 0002: The model returns a QuerySpec; code does everything else

- **Status:** Accepted
- **Date:** 2026-12-13
- **Plan:** sections 1, 3 (AI boundary, AI features), 7.3, 7.8, 7.9, 10.4

## Context

Lupa answers questions about bank transactions in natural language. Letting a model write SQL,
or read the transactions, would make every answer only as safe and as correct as the model, and
would make evaluation a matter of comparing text.

## Decision

The model's only job in a question is to return one of three things, as typed data:

- a **QuerySpec**: the same object the filter controls produce;
- a **clarify** choice between 2–4 QuerySpecs on one dimension;
- an **unsupported** reason from a fixed list.

Ordinary code validates the outcome (Zod and `validateSpec`), compiles the spec to parameterized
SQL, and runs it as a read-only role. The model never writes SQL and never sees a transaction.
It has one read-only tool, merchant lookup. Explain receives facts computed by code, and every
number it writes is checked against them before the text stays on screen. Users see only fixed,
localized messages, apart from that checked Explain text.

### As built (M1.4)

- **Zod 4.6.7** (exact). `src/core/spec.ts` holds the schema of plan 7.3, the source of truth;
  the types are inferred from it, and `src/ai-contract/types.ts` now re-exports the real
  `QuerySpec`.
- **Strict objects:** an unknown key anywhere makes a spec invalid, so nothing outside the
  schema reaches the compiler. Ids must look like catalog ids (`[a-z0-9_]{1,64}`); lists hold
  1–50 values with no repeats (an empty list or a repeat would mean nothing new); amounts are
  non-negative numbers; dates must exist in the calendar; and the text filter has no space at
  either end and no control or format characters (Postgres refuses NUL in a parameter).
- **`validateSpec(spec, catalog)`** parses first, then reports every problem at once as
  `{ code, path, message }`: `invalid_spec` (schema), `unknown_category`, `unknown_merchant`,
  `unknown_account`, `amount_range`, `date_order`, `period_span` (a relative period that runs
  past the current unit, offset + span − 1 > 0) and `too_large` (over the 4 KB a URL carries).
  `specCatalog(datasetId)` gives each dataset's ids, long tail included.
- **`describeSpec(spec, locale, dataset)`** writes the interpretation sentence and the control
  labels. Each period has a sentence form ("in the past 30 days") and a noun form ("the past 30
  days") for comparisons. English counts with countable nouns ("number of expenses"); Spanish
  phrases agree with a noun's gender, feminine only when every noun is.
- **Phrases live in code, not in messages/:** plan 4.6 says these messages are "written in code",
  while plan 7.13 and CLAUDE.md rule 7 put strings in `messages/`. The sentence is assembled from
  grammatical pieces (gender agreement, contractions such as "al", optional parts), which the
  JSON catalogs can't express without large ICU selects. The Spanish table defines a type the
  English one must satisfy, so a phrase can't exist in one language only; the tests pin the
  sentences in both. Interface strings that aren't assembled stay in `messages/`.
- **Formatting:** dates and amounts go through `Intl` with the dataset's locale (`en-US`,
  `es-US`, `es-CO`), keeping its non-breaking and thin spaces, and amounts keep every decimal
  they hold. Plan 7.13 asks for `currencyDisplay: 'narrowSymbol'`, but in English a Colombian
  amount would read "$20,000", against plan 4.8 ("amounts always show the currency"). So
  amounts use `currencyDisplay: 'symbol'`: "COP 20,000" in English, and still "$" for each
  locale's own currency.
- **Encodings:** `encodeSpec`/`decodeSpec` are base64url over canonical JSON (keys sorted,
  undefined dropped), so key order never changes the URL; decoding refuses anything over 4 KB
  or not matching the schema. `hashSpec` is the SHA-256 of the canonical JSON through Web
  Crypto, so it is async and runs in the browser and in Node.

### As built (M1.9)

- **[docs/interpretation-rules.md](../interpretation-rules.md)** is the full version of plan 5, with
  examples in both languages. The plan leaves some questions open, such as a merchant that isn't in
  the data, or a question with no verb. The document settles them with the reading closest to the rules
  the plan gives, and marks each with †.
- `test/docs.test.ts` checks its examples against the code: the JSON, the dates each period covers and
  the sentences shown.

### As built (M3.1): the boundary

- **`src/ai-contract/`** has the types, the Zod schemas that check what a module returns, and `checks.ts`,
  which lists what is wrong with an answer: its shape, ids that don't exist, repeated options, too many
  calls, repairs, sentences or words, and a text called verified whose numbers aren't in the facts.
- **`CatalogContext`** gives the model the dataset, its dates, and the names of categories and accounts in
  both languages. It holds no merchants, because there are 1,330, and no account numbers.
- **`pnpm test:contract`** runs the same cases on any module: the fake in CI, and `src/ai/` when the
  maintainer adds `--real`. It also compares the trace with the searches that were really made.
- **The registry** (`src/server/ai-registry.ts`) refuses the fake in production even when a key is set, so
  the stub in `src/ai/` can't answer there by accident.
- **`AiError`** has a code and, since M3.3, an optional `trace`: what was used before it failed. A module that
  leaves it out is charged everything set aside for the call ([ADR 0008](0008-abuse-and-cost-controls.md)).
- **The fake** knows the example questions, obeys the magic prefixes of plan 7.10, and guesses the rest by
  keywords. The evals (M4) will give it their cases as its oracle.
- **Four example questions changed** from plan 4.7, because the answers were poor. The rules didn't change.
  `src/data/examples.ts` has all 48, and tests run them on four dates.

| Plan 4.7                                       | Now                          | Why                                                  |
| ---------------------------------------------- | ---------------------------- | ---------------------------------------------------- |
| My biggest purchases this year                 | …except rent                 | It listed the rent ten times                         |
| Uber rides over $25, and over 20 mil           | Over $20, and over 10 mil    | One ride in Austin and none in Barranquilla          |
| Refunds in the last 90 days                    | In the last 180 days         | There were none on about 30% of days                 |
| Everything except rent last month, by category | All my spending except rent… | "Everything" sets no direction, so income came first |

## Consequences

- Prompt injection can at worst produce a wrong but valid spec, which the visible filter
  controls expose and the user can edit (plan 10.4).
- Every answer is reachable without AI, through the same controls.
- Evals execute specs with the reference engine and compare results, so two different specs
  with the same result both pass (plan 9.3).
- The spec language limits what can be asked; questions outside it get `unsupported` or a
  clarify, never a guess. Growing it means a schema change, new interpretation rules and new
  eval cases together.

## Alternatives considered

- **Text-to-SQL:** more expressive, but unsafe by construction and hard to evaluate.
- **Retrieval over transactions:** sends data to the model and turns arithmetic into generation.
- **An agent with several tools:** more moving parts and cost for the same questions (non-goal in
  plan 2).
