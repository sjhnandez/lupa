# The AI contract

This page is for the maintainer, who writes `src/ai/`. It says what the module receives, what it must
return, the limits it is held to, how its failures reach the visitor, how to test it, and what the
Claude API does today on the three models. How the module is built is yours to design (plan 8.1). This
page has no prompt text, on purpose (plan 8.5).

`test/docs.test.ts` checks this page's tables against the code, so a table here that disagrees with
`src/ai-contract/` fails CI.

## Where to start

1. Read this page, [the interpretation rules](interpretation-rules.md) and the eval cases in
   [`evals/cases/dev`](../evals/cases/dev).
2. Add `@anthropic-ai/sdk` with an exact version, and replace the stub in `src/ai/index.ts` with S1
   (parse) without the tool. Run `pnpm test:contract --real`.
3. Add S2 (`findMerchants` as a tool), then S3 (Explain). Iterate on the dev split of the evals only.
4. Run the full eval sweep, commit the report, and set the model variables from its recommendation
   (plan 9.5, 9.6).
5. Record the example answers: `pnpm examples:record --real`.

Commit `src/ai/` by hand, without a `Co-Authored-By: Claude` trailer. A pull request that touches
`src/ai/` holds only your commits, and only you merge it. The `authorship` CI job checks both from the
`ai-handover` tag on ([ADR 0010](adr/0010-authorship-boundary-and-model-selection.md), plan 11.7).

## The module

`src/ai/index.ts` exports `createAi`, of type `CreateAi`. Everything it implements is in
`src/ai-contract/`, which is the session's code:

- [`types.ts`](../src/ai-contract/types.ts): `AiModule`, its inputs and outputs, and the trace.
- [`schemas.ts`](../src/ai-contract/schemas.ts): the same shapes as Zod schemas. Every answer is parsed
  with them; nothing from the module is trusted unchecked.
- [`errors.ts`](../src/ai-contract/errors.ts): `AiError` and its seven codes.
- [`checks.ts`](../src/ai-contract/checks.ts): the limits, as functions that list what is wrong with an
  answer. The contract tests and the evals use the same ones.
- [`fake.ts`](../src/ai-contract/fake.ts): the stand-in that the stub re-exports today, and that CI,
  Storybook and the end-to-end tests keep using.

```ts
interface AiModule {
  readonly version: string;
  parse(input: ParseInput, opts: CallOptions): Promise<ParseOutcome>;
  explain(input: ExplainInput, opts: CallOptions): AsyncIterable<ExplainEvent>;
}
type CallOptions = { model: ModelId; signal: AbortSignal; requestId: string };
```

**`version`.** Bump it on any change to a prompt, a tool or a schema. It is part of every cache key and
every eval report, so an old answer is never served for a new prompt. It must not start with `fake`:
the registry ([`ai-registry.ts`](../src/server/ai-registry.ts)) takes such a module for the fake, and
production then switches the AI off rather than serve it.

**`createAi({ apiKey })`** runs once per server process. If it throws, the AI is switched off and the
explorer keeps working; it should only throw on a broken setup, never on a slow network.

**`parse`** gets a question that is already trimmed, NFC-normalized and 1–300 characters long, in either
language whatever the interface's `locale`. It returns a `ParseOutcome`: a `query` with one spec, a
`clarify` with 2–4 different specs and the dimension they differ on, or `unsupported` with a reason.
The route then checks it in two steps: `ParseOutcomeSchema`, then `validateSpec` against the dataset's
catalog. An answer that fails either becomes `invalid_output` (502), and the trace on it is still
charged to the budget.

**`explain`** gets the spec and the facts built from the server's own query: labels, formatted and
rounded numbers, periods, the phrases that may hold digits, and the notes that must be said. It yields
`delta` events, then exactly one `done`. The text of `done` is the one kept, so it may differ from the
deltas. The route checks every number in it with `checkNumbers` ([`numbers.ts`](../src/core/numbers.ts))
whatever `verified` says, and the interface hides a text that isn't verified. Set `verified` honestly:
the contract tests fail a `done` that is verified with an unknown number, and one that isn't verified
when every number is known.

What `explain` gets is ours, not the visitor's. The one place in a spec for their words is `filters.text`,
which is also in `facts.question`. The route answers 404 `no_data` when nothing matches, before it calls the
module, and passes the text as it was looked for, in lower case and without accents. So a text that gets here
is part of a transaction's description. `parse` has no such protection: `question` is whatever somebody typed.

**The trace** lists every API call, the failed ones included, with the model that answered. The budget
is settled from it with [`pricing.ts`](../src/core/pricing.ts): `inputTokens` is the uncached input, as
the API counts it, apart from cache reads and writes. A call whose `model` isn't in the price table (a
refusal fallback, for instance) is charged at the dearest rates on the pricing page. `toolCalls` lists
every `findMerchants` call and only those, and `repairs` counts how many times invalid output went
back to the model.

**Failures** reject with an `AiError`, and only with one. Give it the trace of what was spent so far
(`new AiError(code, message, { trace })`); without one the budget counts everything it set aside for the
call (USD 0.03 for a question, 0.02 for an Explain).

## The context

`ParseInput.context` is built by [`catalog-context.ts`](../src/server/catalog-context.ts) for the
dataset's local date. It holds names and dates, never a transaction or a merchant: there are hundreds of
merchants, so `input.tools.findMerchants(query, limit)` looks them up, best match first, with the same
search as `/api/merchants`.

| Field              | What it holds                                                                               |
| ------------------ | ------------------------------------------------------------------------------------------- |
| `dataset`          | `us` or `co`                                                                                |
| `currency`         | `USD` or `COP`: every amount in the dataset is in it                                        |
| `formattingLocale` | how this reader sees amounts and dates for this dataset, such as `en-US` or `es-CO`         |
| `timeZone`         | the dataset's time zone, which every period is resolved in                                  |
| `today`            | the dataset's local date, `YYYY-MM-DD`                                                      |
| `weekStart`        | `sun` or `mon`, for "this week"                                                             |
| `window`           | the days with data, `from` and `to`; the last one is yesterday                              |
| `categories`       | each parent with a null `parentId`, then its children; ids and names in English and Spanish |
| `accounts`         | ids, kinds (`checking`, `credit`, `savings`) and names in both languages                    |
| `kinds`            | the kinds of transaction a spec can filter by                                               |

`today` and `window` change every day, so a prompt that puts them before the parts that don't change
loses its cache once a day per dataset at least.

## The interpretation rules

[docs/interpretation-rules.md](interpretation-rules.md) says what a question means: which dates a
period covers, when "spend" leaves out transfers, how merchants are matched, which view answers which
question, when to ask back and what to turn down. The evals grade against it, and its twelve examples
are checked against the code. If a rule looks wrong, say so in an issue: a rule changes only together
with the eval cases that depend on it.

## The limits

These come from plan 8.2 and live in [`checks.ts`](../src/ai-contract/checks.ts). The contract tests
check them on every answer; the time to first text is measured by the evals.

| Limit                                      | Value | Constant                   |
| ------------------------------------------ | ----- | -------------------------- |
| API calls for one question                 | 3     | `PARSE_LIMITS.calls`       |
| Repairs of invalid output for one question | 1     | `PARSE_LIMITS.repairs`     |
| Time for one question, in ms               | 15000 | `PARSE_LIMITS.ms`          |
| API calls for one Explain                  | 2     | `EXPLAIN_LIMITS.calls`     |
| Sentences in an Explain text               | 2     | `EXPLAIN_LIMITS.sentences` |
| Words in an Explain text                   | 60    | `EXPLAIN_LIMITS.words`     |
| Time for one Explain, in ms                | 30000 | `EXPLAIN_LIMITS.ms`        |
| Time to stop once the signal fires, in ms  | 2000  | `ABORT_MS`                 |

The signal in `CallOptions` fires when the visitor leaves or the time is up. The route waits
`ABORT_MS` more for the module to reject; after that it stops waiting, logs the call as aborted, and
charges the whole reservation, since nothing says what was spent. Pass the signal to every API call and
every tool call.

S2 adds two rates, which only the evals can measure: `findMerchants` is called for at least 95% of the
cases that name a merchant and at most 10% of those that don't. S3 adds a p50 time to first text of
1.5 s or less on the chosen model.

## The errors

Each code becomes one response (plan 7.8, [`ai-failure.ts`](../src/server/ai-failure.ts)), and the
interface has a message for each (plan 4.6). The routes add their own failures before the module is
called: `ai_disabled`, `no_data` (only Explain), `bot_check_failed`, `rate_limited` and `budget_exhausted`.

| AiError          | When                                                                              | Response             |
| ---------------- | --------------------------------------------------------------------------------- | -------------------- |
| `timeout`        | the API took too long, or the SDK's own timeout ran out                           | 504 `ai_timeout`     |
| `rate_limited`   | Anthropic's rate limit: a 429 (the visitor's own limits are the route's)          | 503 `ai_busy`        |
| `overloaded`     | the API is overloaded: a 529                                                      | 503 `ai_busy`        |
| `refused`        | `stop_reason: "refusal"`, with no fallback left to try                            | 422 `ai_refused`     |
| `invalid_output` | the output still fails the schema after its one repair                            | 502 `invalid_output` |
| `aborted`        | the signal fired; nobody reads the answer, and it isn't logged as an error        | 499 `aborted`        |
| `upstream`       | anything else: a 5xx, a dropped connection, a 4xx that means the request is wrong | 502 `ai_failed`      |

Once the signal has fired, reject with `aborted` and the route tells which it was: the visitor leaving
or the time running out (a 504). A rejection that isn't an `AiError`, or an `aborted` when the signal
hasn't fired, breaks the contract: the route logs it and answers `ai_failed`.

## Running the tests and the evals

The session runs everything below on the fake. The `--real` runs call the API with the key in
`.env.local`, which only you have, and they cost money, so they are yours to run.

| Command                                  | What it does                                                                                                                                         |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm test:contract`                     | the contract tests on the fake, as CI runs them                                                                                                      |
| `pnpm test:contract --real`              | the same tests on `src/ai/` with Sonnet 5.5: about a dozen API calls, a few cents                                                                    |
| `pnpm test:contract --real --model <id>` | the same on another of the three models                                                                                                              |
| `pnpm examples:record`                   | asks the fake the 48 example questions, as a dry run                                                                                                 |
| `pnpm examples:record --real`            | records `src/ai/`'s answers on Opus 5.5 (`--model` for another) into `data/examples/`, for up to a dollar or two, so visitors' examples cost nothing |

[The contract tests](../test/contract/ai.contract.ts) ask five questions (a category and a period in
each language, a misspelled merchant, words that fit several merchants, something off topic) and check
each answer with `parseProblems`, the time, and that the trace lists exactly the searches made. They
check that a poem request is unsupported, that both methods reject with `aborted` within `ABORT_MS`
before they start and halfway through, and that Explain streams a short, verified text in both
languages with `explainProblems`. They refuse to run `--real` on the stub.

The evals ask the [cases](../evals/cases) and grade the answers by running them, so a query written another
way passes when its result is the same. `pnpm eval` asks the fake. While you work:

```
pnpm eval --impl real --split dev --models claude-sonnet-5-5 --runs 1
```

It loads `.env.local` itself, prints what the run should cost, refuses to start above `--max-cost` (USD
3.00 unless you say otherwise), and writes the report with each failure and its diff to `evals/reports/`.
Besides what the contract tests check, an explanation fails when it leaves out the main figure
(`facts.main`) exactly as `formatted`, so a count is "3" and not "three", or gives advice, in the words of
[`advice.ts`](../evals/graders/advice.ts). For a list with a limit, the first amount will do too. Run it on the dev split only: the test split is for the launch
report and the monthly check. [evals.md](evals.md) has the method, every flag, and how to add a case.

## Checklist

What a review of `src/ai/` (`/review-ai`) looks for, with what checks each item.

**S1, parse**

- [ ] Every answer passes `ParseOutcomeSchema` and `validateSpec` (contract tests, evals).
- [ ] It follows the interpretation rules (evals).
- [ ] At most 3 API calls and 15 s per question (contract tests, evals).
- [ ] Rejects with `aborted` within 2 s of the signal, and passes the signal to every call (contract
      tests).
- [ ] Repairs invalid output at most once, sending the validation errors back; then `invalid_output`
      (its own unit tests).
- [ ] Maps 429, 529, refusals, timeouts and network failures to their codes, one by one, not with a
      catch-all (its own unit tests; review).
- [ ] The trace has every API call, the failed ones and retries included, and every tool call (contract
      tests, review).
- [ ] Output is constrained by a schema, not parsed out of free text (review).
- [ ] Repeated calls read from the prompt cache: `cacheReadTokens` above zero from the second call
      (trace, evals).

**S2, merchant lookup**

- [ ] `findMerchants` is a model tool, and its input is validated before it runs (review).
- [ ] Called for at least 95% of the cases that name a merchant and at most 10% of the others (evals).

**S3, Explain**

- [ ] Deltas, then exactly one `done` (contract tests).
- [ ] At most 2 sentences and 60 words, in the interface language (contract tests, evals).
- [ ] Only numbers from the facts, and `verified` set honestly (contract tests, evals, the route's
      backstop).
- [ ] At most 2 API calls, and honours abort (contract tests).
- [ ] Time to first text, p50, 1.5 s or less on the chosen model (evals).

**The module**

- [ ] `version` bumped with every prompt, tool or schema change, and not starting with `fake`.
- [ ] Unit tests for its own logic: repair, error mapping, the number check (plan 8.3).
- [ ] The three models compared on cost, latency and accuracy in the eval report (plan 9.4).

## Claude API notes

Checked against the Claude API docs on 2026-12-22. Plan 8.4 has the same notes from earlier in
December; where they differ, this page is the newer one. The docs move, so check them again before
relying on a detail.

### The models and their prices

USD per million tokens, as [`pricing.ts`](../src/core/pricing.ts) charges them. Cache writes are for
the 5-minute cache; a 1-hour write costs 2 × input.

| Model               | Input | Output | Cache reads | Cache writes |
| ------------------- | ----- | ------ | ----------- | ------------ |
| `claude-haiku-5-5`  | 0.10  | 0.50   | 0.01        | 0.125        |
| `claude-sonnet-5-5` | 2     | 10     | 0.10        | 2.50         |
| `claude-opus-5-5`   | 4     | 20     | 0.20        | 5            |

Haiku 5.5 charges more for a whole request whose prompt, cache reads and writes included, is over
100,000 tokens: 0.50 / 2.50. A question's prompt is far below that, and `pricing.ts` handles it anyway.

Opus 5.6 and Sonnet 5.6 have come out since the plan was written, at the same prices as the 5.5
models. The 5.5 models stay available until September 2027 at the earliest. Adding a model changes the
contract (`ModelId`, the price table, the model selection in ADR 0010), so it is a session task: ask in
an issue.

### Thinking and effort

- **All three think by default** (adaptive thinking), and `output_config.effort` sets how much:
  `low`, `medium`, `high`, `xhigh` or `max`. `budget_tokens` returns a 400 on all three.
- **The default effort differs:** `medium` on Opus 5.5 and Haiku 5.5, `high` on Sonnet 5.5. Set it
  explicitly, so the three models are compared at the levels you chose.
- **Turning thinking off:**
  - Opus 5.5 can't. `thinking: { type: "disabled" }` returns a 400 at every effort level; lower the
    effort instead.
  - Sonnet 5.5 can only with `thinking: { type: "between_tools" }`, at effort `high` or below, with
    no other field beside it. `disabled` returns a 400.
  - Haiku 5.5 takes `disabled`, at effort `high` or below.
- Thinking text comes back empty by default (`display: "omitted"`), and thinking counts toward
  `max_tokens`. Read content blocks by `type`, never by position, and pass thinking blocks back
  unchanged with tool results.

### Structured output and tools

- **Structured outputs:** a JSON schema in `output_config.format`, or a tool with `strict: true`. The
  SDK's `zodOutputFormat()` with `client.messages.parse()` turns a Zod schema into the format and
  checks the answer against it.
- **The schema has limits** on the 5.5 models: no `oneOf`, no numeric bounds, `minItems` of 0 or 1
  only, `additionalProperties: false` on every object, and in one request at most 24 optional
  properties and 16 union-typed ones across every strict schema. The TypeScript SDK's helpers take
  unsupported bounds out of the schema it sends, write them into descriptions and check them on the
  answer, but they don't reduce the counts. The contract's `ParseOutcomeSchema` result,
  as JSON Schema, has 56 optional properties, 7 unions, `oneOf` and 44 numeric bounds; one
  `QuerySpecSchema` has 28 optional properties. So it can't be sent as it is, and whatever the model
  fills in has to become a `QuerySpec` in your code, still checked by the contract schemas afterwards.
- **No forced tool choice on Opus 5.5 and Sonnet 5.5:** `tool_choice` of `any` or `tool` returns a 400.
  Use `auto` and say in the prompt when to call the tool. Haiku 5.5 accepts a forced tool, but then
  calls it without thinking first.
- **Tool inputs:** with `eager_input_streaming: true` on a tool, its input streams as it is written
  and the API no longer checks it, so it can arrive truncated or invalid. Check every tool input
  against its schema before calling `findMerchants`, and check the stop reason (`max_tokens`,
  `refusal`) before running any tool.
- **Sampling:** leave out `temperature`, `top_p` and `top_k`. Sonnet 5.5 and Opus 5.5 return a 400 for
  any of them, and Haiku 5.5 for any value but the default.

### Refusals

A refusal is an HTTP 200 with `stop_reason: "refusal"` and a `stop_details` whose `category` and
`explanation` can be null. Check the stop reason before reading the content, and drop any partial
output. Sonnet 5.5 and Opus 5.5 can retry on another model inside the same request:
`fallbacks: "default"` with the `server-side-fallback-2026-07-01` beta. The answer then comes from
another model, which belongs in the trace under its own id. Haiku 5.5 has no server-side fallback.
Some requests with a schema are refused with no fallback attempt.

### Prompt caching

- The shortest prefix that can be cached is 512 tokens on all three models. A shorter one is silently
  not cached: no error, and zero cache reads and writes in `usage`.
- The prefix runs `tools`, then `system`, then `messages`. A change to any byte invalidates everything
  after it, and so does a change to `output_config.format`.
- Confirm caching with `usage.cache_read_input_tokens` on the second of two identical calls. Map
  `cache_read_input_tokens` and `cache_creation_input_tokens` to the trace's `cacheReadTokens` and
  `cacheWriteTokens`; `input_tokens` is already the uncached part.

### Errors, retries and abort

- **The SDK's error classes** (properties of `Anthropic`): `RateLimitError` (429),
  `OverloadedError` (529), `InternalServerError` (every 5xx), `BadRequestError` (400),
  `APIConnectionTimeoutError` (the SDK's own timeout), `APIConnectionError` (no response at all),
  `APIUserAbortError` (the request's signal fired) and `APIError` (every one of them). A class also
  catches its subclasses, so put the narrower one first. An error during a stream arrives after a 200
  and isn't retried.
- **A 429 can be a spend cap,** with no `retry-after`, that keeps failing until the cap changes; its
  error code tells it from a rate limit.
- **The SDK retries twice by default** (connection errors, timeouts, 408, 409, 429 and 5xx), with
  backoff or as `retry-after` says. Those retries are invisible to the module: they don't show in the
  trace and they spend the 15 s. Decide `maxRetries` and the request `timeout` (milliseconds in
  TypeScript) with that in mind.
- **Abort:** pass `{ signal }` as a request option to `messages.create` or `messages.stream`, or call
  `stream.controller.abort()`. The SDK then throws `APIUserAbortError`, which becomes `aborted`.

## What the session does and doesn't do

The session (Claude Code, under CLAUDE.md) explains an API feature or a failed eval when you ask,
reviews `src/ai/` with `/review-ai` in pull request comments only, and runs the fake-mode tests. It
doesn't edit `src/ai/`, call the API, or write prompt text for you to paste (plan 8.5). Anything the
module needs from the rest of the app (a field in the context, a new error, a model) is a change to
`src/ai-contract/` or `src/server/`, which the session makes in its own pull request.
