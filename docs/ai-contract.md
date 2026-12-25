# The AI contract

This page is for the maintainer, who writes `src/ai/`. It says what the module receives, what it must
return, the limits it is held to, how its failures reach the visitor, how to test it, and what the
DeepSeek API does today on the two models. How the module is built is yours to design (plan 8.1). This
page has no prompt text, on purpose (plan 8.5).

`test/docs.test.ts` checks this page's tables against the code, so a table here that disagrees with
`src/ai-contract/` fails CI.

## Where to start

1. Read this page, [the interpretation rules](interpretation-rules.md) and the eval cases in
   [`evals/cases/dev`](../evals/cases/dev).
2. Add `openai` with an exact version ([the client](#the-client)), and replace the stub in `src/ai/index.ts` with S1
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
is settled from it with [`pricing.ts`](../src/core/pricing.ts): `inputTokens` is the input that wasn't in the
cache, which is not what DeepSeek calls `input_tokens` ([what goes in the trace](#what-goes-in-the-trace)). A
call whose `model` isn't in the price table is charged as the dearest one that is. `toolCalls` lists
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

| AiError          | When                                                                                   | Response             |
| ---------------- | -------------------------------------------------------------------------------------- | -------------------- |
| `timeout`        | the API took too long, or the SDK's own timeout ran out                                | 504 `ai_timeout`     |
| `rate_limited`   | DeepSeek's limit: a 429 (the visitor's own limits are the route's)                     | 503 `ai_busy`        |
| `overloaded`     | the API is overloaded: a 503                                                           | 503 `ai_busy`        |
| `refused`        | [the safety check](#refusals-and-the-safety-review) stopped the question or the answer | 422 `ai_refused`     |
| `invalid_output` | the output still fails the schema after its one repair                                 | 502 `invalid_output` |
| `aborted`        | the signal fired; nobody reads the answer, and it isn't logged as an error             | 499 `aborted`        |
| `upstream`       | anything else: a 5xx, a dropped connection, a 4xx that means the request is wrong      | 502 `ai_failed`      |

Once the signal has fired, reject with `aborted` and the route tells which it was: the visitor leaving
or the time running out (a 504). A rejection that isn't an `AiError`, or an `aborted` when the signal
hasn't fired, breaks the contract: the route logs it and answers `ai_failed`.

## Running the tests and the evals

The session runs everything below on the fake. The `--real` runs call the API with the key in
`.env.local`, which only you have, and they cost money, so they are yours to run.

| Command                                  | What it does                                                                                                                                      |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm test:contract`                     | the contract tests on the fake, as CI runs them                                                                                                   |
| `pnpm test:contract --real`              | the same tests on `src/ai/` with Flash: about a dozen API calls, a few cents                                                                      |
| `pnpm test:contract --real --model <id>` | the same on the other model                                                                                                                       |
| `pnpm examples:record`                   | asks the fake the 48 example questions, as a dry run                                                                                              |
| `pnpm examples:record --real`            | records `src/ai/`'s answers on Flash (`--model` for the other) into `data/examples/`, for well under a dollar, so visitors' examples cost nothing |

[The contract tests](../test/contract/ai.contract.ts) ask five questions (a category and a period in
each language, a misspelled merchant, words that fit several merchants, something off topic) and check
each answer with `parseProblems`, the time, and that the trace lists exactly the searches made. They
check that a poem request is unsupported, that both methods reject with `aborted` within `ABORT_MS`
before they start and halfway through, and that Explain streams a short, verified text in both
languages with `explainProblems`. They refuse to run `--real` on the stub.

The evals ask the [cases](../evals/cases) and grade the answers by running them, so a query written another
way passes when its result is the same. `pnpm eval` asks the fake. While you work:

```
pnpm eval --impl real --split dev --models deepseek-flash --runs 1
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
- [ ] Maps 429, 503, refusals, timeouts and network failures to their codes, one by one, not with a
      catch-all (its own unit tests; review).
- [ ] The trace has every API call, the failed ones and retries included, and every tool call (contract
      tests, review). A call that was cut short is there with [the most it can have used](#what-goes-in-the-trace)
      (its own unit tests).
- [ ] Output is constrained by a schema, not parsed out of free text (review).
- [ ] Repeated calls read from the prompt cache: `cacheReadTokens` above zero from the third question on, or
      soon after (trace, evals).

**S2, merchant lookup**

- [ ] `findMerchants` is a model tool, and its input is validated before it runs (review).
- [ ] Called for at least 95% of the cases that name a merchant and at most 10% of the others (evals).

**S3, Explain**

- [ ] Deltas, then exactly one `done` (contract tests).
- [ ] At most 2 sentences and 60 words, in the interface language (contract tests, evals).
- [ ] Only numbers from the facts, and `verified` set honestly (contract tests, evals, the route's
      backstop).
- [ ] At most 2 API calls, and honours abort, also halfway through the stream (contract tests).
- [ ] Time to first text, p50, 1.5 s or less on the chosen model (evals).

**The module**

- [ ] `version` bumped with every prompt, tool or schema change, and not starting with `fake`.
- [ ] Unit tests for its own logic: repair, error mapping, the number check (plan 8.3).
- [ ] The two models compared on cost, latency and accuracy in the eval report (plan 9.4).

## DeepSeek API notes

Checked against [DeepSeek's documentation](https://api-docs.deepseek.com) and the code of `openai` 7.82.1 on
2026-12-25. Nobody has called the API for Lupa yet, so nothing here was tried. The docs move: check again before
relying on a detail. [ADR 0020](adr/0020-deepseek-instead-of-claude.md) says why it is DeepSeek.

### The client

- **The SDK is OpenAI's,** pointed at DeepSeek: `new OpenAI({ apiKey, baseURL: 'https://api.deepseek.com' })`. Pass
  the key that `createAi` gets. Without one, the SDK looks for `OPENAI_API_KEY`.
- **Use the Responses API,** `client.responses.create`. It is the one that takes a JSON schema for the answer. Chat
  Completions only promises some valid JSON.
- **It remembers nothing between calls.** For the second call of a question, send everything again: the question,
  what the model answered and the result of the tool.
- **A parameter that it doesn't know is ignored without an error,** so a misspelled one looks as if it worked.
  Those that only DeepSeek has, such as `safety_check`, aren't in the SDK's types and need a `@ts-expect-error`.

### The models and their prices

USD per million tokens at peak hours, as [`pricing.ts`](../src/core/pricing.ts) charges them at any hour. Outside
01:00–04:00 and 06:00–10:00 UTC on Chinese working days the bill is half. Writing to the cache has no price of its
own.

| Model             | Input | Output | Cache reads | Cache writes |
| ----------------- | ----- | ------ | ----------- | ------------ |
| `deepseek-flash`  | 0.30  | 1.20   | 0.006       | 0.30         |
| `deepseek-v4-pro` | 1.32  | 3.96   | 0.044       | 1.32         |

`deepseek-flash` is a name for the newest Flash, and moved to another version on 2026-12-14. If your results change
and your code didn't, look at the [changelog](https://api-docs.deepseek.com/updates).

Adding a model changes the contract (`ModelId`, the price table, the model selection in ADR 0010), so it is a
session task: ask in an issue.

### Thinking and effort

- **Both models think before they answer, unless told not to.** `reasoning: { effort: 'none' }` switches it off;
  `low`, `high` (the default) and `max` set how much. `medium` means `high`.
- **Thinking is billed as output** and counts toward `max_output_tokens`. It also takes time, and Explain has 1.5 s to
  its first text. So choose the effort on purpose, for each of the two methods, and let the evals judge.
- `temperature` does nothing while the model thinks.

### Structured output and tools

- **A schema for the answer:** `text: { format: { type: 'json_schema', name, schema } }`. The SDK's
  `zodTextFormat(schema, name)`, from `openai/helpers/zod`, makes one from a Zod schema, and
  `client.responses.parse` reads the answer with it.
- **Its limits aren't documented.** Those of DeepSeek's strict tools are, and are a good guess: every property is
  required, `additionalProperties` is `false`, `anyOf` and `enum` work, and lengths of strings and lists can't be
  set. The SDK's helper throws on an `.optional()` that isn't also `.nullable()`.
- **The contract's schema can't be sent as it is.** The `ParseOutcomeSchema` result, as JSON Schema,
  has 56 optional properties, 7 unions, `oneOf` and 44 numeric bounds; one `QuerySpecSchema` has 28 optional properties.
  So the model fills in a simpler shape of yours, and your code turns that into a `QuerySpec`, which the contract
  schemas check.
- **A tool's input isn't checked.** The model can write invalid JSON or a field that doesn't exist, so check the input
  against its schema before calling `findMerchants`. `strict: true` on a tool needs the beta address,
  `https://api.deepseek.com/beta`.
- **Leave `tool_choice` on `auto`,** and say in the prompt when to look a merchant up. While the model thinks, Chat
  Completions answers a forced tool with a 400, and the page on the Responses API doesn't say.
- **Several tool calls can come at once,** and it can't be switched off. Answer each one by its `call_id`.
- **After a tool call, send the `reasoning` item back too,** with the rest of what the model gave. Chat Completions
  returns a 400 without it.

### Refusals and the safety review

- **A refusal is a normal response** with `status: 'incomplete'` and `incomplete_details.reason: 'content_filter'`.
  Look at `status` before you read the text. The other reason, `max_output_tokens`, is an answer that was cut off.
- **A question can also be turned away with a 400** that says "Content Exists Risk". That is `refused` as well, and
  not `upstream` like the other 400s. DeepSeek bills its input at the price of a cache read.
- **`safety_check: { level: 'high' }`** has DeepSeek review the question and the answer, and it asks services that are
  open to the public to send it. The review is billed as output, and it comes at the end: a streamed text can be
  refused after the reader has seen it. `done` never comes then, and the interface removes the text.

### Prompt caching

- **It is automatic.** There is nothing to switch on, and nothing to pay for a write.
- **It works on the start of the prompt.** What never changes goes first, and the question last. One different
  character ends the shared part.
- **The first two questions read nothing from it.** DeepSeek keeps a shared start once it has seen it in two
  requests, which takes seconds. From the third on, `cacheReadTokens` should be above 0. It makes no promise, and
  forgets after hours or days without use.

### What goes in the trace

| Trace              | From the response's `usage`                                          |
| ------------------ | -------------------------------------------------------------------- |
| `inputTokens`      | `input_tokens` less `input_tokens_details.cached_tokens`             |
| `cacheReadTokens`  | `input_tokens_details.cached_tokens`                                 |
| `cacheWriteTokens` | 0                                                                    |
| `outputTokens`     | `output_tokens`, which already has the thinking and the review in it |

**Take the cached tokens off yourself.** `input_tokens` has them in it, and without the subtraction the budget
counts them twice, once at the full price of input, which is 30 to 50 times theirs.

In a stream, `usage` comes with the last event only: `response.completed`, `response.incomplete` or `response.failed`.
So a call that failed has none, and there are two cases:

- **It was turned away** (a 429, a 503 or a 4xx): it used nothing, or next to nothing. List it with zeros.
- **It was cut short** (your signal, a timeout, a lost connection, a 500): it may have used something, and nobody
  says how much. List the most it can have been: an input token for every 2 characters you sent, none of them cached
  (DeepSeek counts about 0.3 for a character of English), and as many output tokens as `max_output_tokens`, which you
  therefore have to set. With a limit of 3,000 that is less than a cent on Flash.

Don't leave the trace out in the second case. The budget then counts all it had set aside, USD 0.03 for a question, and
one visitor who cancels 10 questions and 10 explanations uses up everyone's day.

### Errors, retries and abort

| What the SDK throws                 | When                          | `AiError`                         |
| ----------------------------------- | ----------------------------- | --------------------------------- |
| `APIUserAbortError`                 | your signal fired             | `aborted`                         |
| `APIConnectionTimeoutError`         | the SDK's own timeout ran out | `timeout`                         |
| `APIConnectionError`                | no response at all            | `upstream`                        |
| `RateLimitError`                    | 429: too many calls at once   | `rate_limited`                    |
| `InternalServerError`, `status` 503 | the server is overloaded      | `overloaded`                      |
| `InternalServerError`, any other    | 500 or 504                    | `upstream`                        |
| `BadRequestError`                   | 400: a request that is wrong  | `upstream`, or `refused` as above |
| `AuthenticationError`               | 401: the key is wrong         | `upstream`                        |
| `APIError`, `status` 402            | the account has no money left | `upstream`                        |
| `UnprocessableEntityError`          | 422: a parameter is wrong     | `upstream`                        |

- **Put the narrower class first.** They all extend `APIError`, and the timeout extends `APIConnectionError`.
- **A stream that you abort ends without an error.** The SDK's loop just stops, as if the text were complete. After it,
  look at `signal.aborted` and at whether `response.completed` came, or Explain will hand over half a text.
- **An error can also come inside a stream,** after a 200, as a `response.failed` event.
- **The SDK tries again twice by default,** after a dropped connection, a timeout, a 408, 409 or 429, and every 5xx.
  Those attempts don't show in your trace and use up the 15 s. Its own timeout is 10 minutes. Set `maxRetries` and
  `timeout`, in milliseconds, with that in mind.
- **To abort,** pass `{ signal }` as the second argument of `responses.create`.

## What the session does and doesn't do

The session (Claude Code, under CLAUDE.md) explains an API feature or a failed eval when you ask,
reviews `src/ai/` with `/review-ai` in pull request comments only, and runs the fake-mode tests. It
doesn't edit `src/ai/`, call the API, or write prompt text for you to paste (plan 8.5). Anything the
module needs from the rest of the app (a field in the context, a new error, a model) is a change to
`src/ai-contract/` or `src/server/`, which the session makes in its own pull request.
