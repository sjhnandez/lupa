# ADR 0020: DeepSeek answers the questions, not Claude

- **Status:** Accepted
- **Date:** 2026-12-25
- **Plan:** departs from 3 (Production model, API keys), 7.9 (`ModelId`, the prices), 8.4 and 9.5. The plan's
  text is changed where it names the API

## Context

The plan has the app call Claude, with three models to compare. Before writing `src/ai/`, the maintainer decided on
DeepSeek for its price. Nothing real had been called yet: the module is still the stub, `latest.json` is the
fake's report and no example is recorded, so the switch costs code and docs but no results.

This is about the model that answers visitors. Claude Code still writes everything outside `src/ai/`
([ADR 0010](0010-authorship-boundary-and-model-selection.md)).

## Decision

- **Two models:** `deepseek-flash`, the default for both routes until a report recommends otherwise, and
  `deepseek-v4-pro`. The evals compare both, and the rule of plan 9.6 chooses.
- **The ledger charges the price of peak hours at any time.** DeepSeek asks half as much outside 01:00–04:00
  and 06:00–10:00 UTC on Chinese working days. A trace doesn't say when a call was made, and the budget may
  count too much but never too little.

  | USD per million tokens, at peak | Input | Output | Cache reads |
  | ------------------------------- | ----- | ------ | ----------- |
  | `deepseek-flash`                | 0.30  | 1.20   | 0.006       |
  | `deepseek-v4-pro`               | 1.32  | 3.96   | 0.044       |

- **A model that isn't in the table costs as much as V4 Pro,** the dearest one there is.
- **The contract stays as it was,** down to `cacheWriteTokens`, which DeepSeek doesn't report and which is 0 from
  now on. It is a column of `ai_requests` and a field of every report, and another provider may need it.
- **The key** is `DEEPSEEK_API_KEY` in Vercel and `.env.local`, and `DEEPSEEK_API_KEY_EVALS` in GitHub's secrets.
- **The module will use the `openai` package,** which is what DeepSeek documents for its Responses API, at an exact
  version: 7.82.1 when this was written. The maintainer adds it with the module.
- **Visitors are told before they ask.** The footer names DeepSeek, and /about says that it stores data in China.
  DeepSeek's [terms](https://cdn.deepseek.com/policies/en-US/deepseek-open-platform-terms-of-service.html)
  (3.3) make that the developer's duty.

## Consequences

- **It's cheaper than Sonnet and Opus, but not than Haiku.** For the evals' guess of a typical question (1,200 tokens
  in, 8,000 from the cache and 1,000 out):

  | Model             | USD per 1,000 questions |
  | ----------------- | ----------------------- |
  | Claude Haiku 5.5  | 0.70                    |
  | `deepseek-flash`  | 1.61, or 0.80 off-peak  |
  | `deepseek-v4-pro` | 5.90, or 2.95 off-peak  |
  | Claude Sonnet 5.5 | 13.20                   |
  | Claude Opus 5.5   | 26.40                   |

  The full comparison comes to about USD 3 instead of 9.55, and the monthly check can start without a report.

- **`deepseek-flash` is an alias.** On 2026-12-14 it moved to a new version under the same name. An answer can change
  without a commit, so the monthly check matters more than it did. Cached answers last a day, so they follow soon.
- **There is no spend limit behind ours.** Claude's Console had one for each workspace. DeepSeek has one prepaid
  balance for the whole account, and its documentation has no limit by key. So the last line is the balance: keep
  it small. Evals and production share it, and an eval that empties it stops the demo with a 402, which visitors see
  as `ai_failed`. The caps of `pnpm eval` are what prevents that.
- **Questions leave for China.** DeepSeek's terms say that inputs stay the developer's, and its
  [privacy policy](https://cdn.deepseek.com/policies/en-US/deepseek-privacy-policy.html) that it doesn't cover the
  end users of other people's apps. Neither says how long an API input is kept or whether it trains a model. The
  data here is synthetic, so what matters is what a visitor types.
- **The safety review is a choice of the module.** DeepSeek asks public services to send
  `safety_check: { level: "high" }`. It costs output tokens and time, and it can end an answer that was already
  streaming.
- **A call that was cut short has no usage,** not even for its input, since DeepSeek sends that with the last event. The
  module lists the most it can have used ([ai-contract.md](../ai-contract.md#what-goes-in-the-trace)). Without that the
  ledger counts all that was set aside, and one visitor could cancel the day's budget away.
- **The ledger, /stats and the reports say more than the bill does,** up to twice as much, because of the peak prices.

Look at this again if the evals don't reach the launch gate (plan 9.7) on either model, or if the prices change.

## Alternatives considered

- **Claude Haiku 5.5:** cheaper by that guess, with a spend limit for each workspace, and one of the plan's three. The
  maintainer prefers DeepSeek.
- **Both providers behind one contract:** the evals could compare all five. It would mean two SDKs, two keys and two
  error mappings in a module that one person writes by hand, before there is a first number.
- **DeepSeek's Claude-compatible endpoint:** it would keep the Anthropic SDK, but it has no output schema, and the
  module must not read its answer out of free text (plan 8.3).
- **Chat Completions with strict tools:** they do take a schema, but only on the beta address. The Responses API has
  `json_schema` output without it.
- **`deepseek-v4-pro` as the default:** more than three times the price, with no result yet that asks for it.
