# Runbook

How to deploy Lupa, undo a deployment, and deal with what goes wrong. It's for the maintainer: most steps need
their Vercel, DeepSeek, Cloudflare or Neon account. What the platforms do was checked against their
documentation on 2026-12-22, and DeepSeek's on 2026-12-25. Its pages for keys and usage need an account, so what is said of
those two is still to be seen.

Until the launch the address below doesn't exist. Production is then at its Vercel address, behind
Vercel's login. [launch.md](launch.md) has the steps that are left.

`vercel` below stands for `pnpm dlx vercel@69.6.0`, run in the repository's folder.

## Is it working?

Open [/api/health](https://lupa.superseb.xyz/api/health). It says 200 when the database answers and 503 when it
doesn't:

| Field               | Good        | Otherwise                                                                                                                                                      |
| ------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `database`          | `ok`        | `unreachable`: nothing works. See Neon's status, then the function's log                                                                                       |
| `ai.implementation` | `real`      | `fake`: `AI_IMPL` is wrong. Production never answers with the fake, so the AI is off                                                                           |
| `ai.configured`     | `true`      | `false`: `DEEPSEEK_API_KEY` is missing, `src/ai/` is still the stub, or it can't be created. Only the last one writes to the log                               |
| `ai.enabled`        | `true`      | `false`: the [kill switch](#switching-the-ai-off) is on                                                                                                        |
| `budget`            | `available` | `day_exhausted` or `month_exhausted`: [the budget is reached](#the-budget-is-reached). `unknown`: the ledger can't be read, or a variable has an invalid value |

The explorer works without the AI, so `ai` and `budget` don't change the status.

**The table `ai_requests` is the record.** Every AI request leaves a row for 30 days, with what came of it, the
tokens, the cost and the time, and not the address. `/stats` adds them up. For more, ask in Neon's SQL Editor:

```sql
select route, model, result_kind, error_code, count(*), sum(cost_usd)
from ai_requests
where created_at > now() - interval '1 day'
group by 1, 2, 3, 4
order by 6 desc;
```

**The logs** are in Vercel, under the project's Logs, and **the Hobby plan keeps them for one hour.** They have the
same line for each request, without the question, and beside a failure its reason, which is nowhere else. So for
an `ai_failed` or a 500, look at once, or wait for the next one with the page open.

| A visitor sees             | Code               | Look at                                                                                                                            |
| -------------------------- | ------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| The AI is switched off     | `ai_disabled`      | The kill switch, `AI_IMPL` and the key: `/api/health`                                                                              |
| A bot check that failed    | `bot_check_failed` | If it's everyone: Cloudflare's status, `TURNSTILE_SECRET_KEY`, and the widget's list of host names                                 |
| Too many questions         | `rate_limited`     | Nothing, for one visitor. If `scope` is `everyone`, 400 questions were asked today                                                 |
| The budget is used up      | `budget_exhausted` | [The budget is reached](#the-budget-is-reached)                                                                                    |
| The AI is busy             | `ai_busy`          | [DeepSeek's status page](https://status.deepseek.com)                                                                              |
| The AI took too long       | `ai_timeout`       | The same, and the latency lines in `/stats`                                                                                        |
| The AI declined            | `ai_refused`       | The question, in `ai_requests`, if many ordinary ones are declined. The model decides this, and the visitor can put it another way |
| An answer that isn't valid | `invalid_output`   | `src/ai/`: run the evals. One now and then is normal                                                                               |
| Something went wrong       | `ai_failed`        | The log, within the hour. A key that was revoked, or a DeepSeek account without money (a 402), ends up here                        |

## Deploying

**A merge to main is a deployment.** Vercel builds it, and the build migrates the database, seeds the catalog and
brings the data up to date before it builds the app (`scripts/db-deploy.ts`). If any of that fails, the
deployment fails and the last one stays up. **What the build did to the database stays,** since nothing undoes it. So
after a failed build the older code runs on the newer database, as after a [rollback](#rolling-back), with the same
consequences. Don't leave the fix for tomorrow.

1. Merge the pull request once CI is green.
2. Wait for the deployment in Vercel, then open `/api/health` and the page.

**A release** is a merge too: release-please keeps a pull request open with the next version and its changelog.
Merging it tags the version.

**A migration has to work with the code before it,** since that code runs until the new deployment is up, and again
after a rollback. So first add, in one release, and remove what nothing uses in a later one.

**A preview that fails in the Neon step** has run into the free plan's 10 database branches. Delete old preview
deployments in Vercel, which deletes their branches, and deploy again
([ADR 0004](adr/0004-postgres-neon-drizzle.md)).

## Rolling back

```sh
vercel list --environment production --status READY    # the newest first
vercel rollback <deployment-url>                       # without one, it rolls nothing back
vercel rollback status
```

Or in Vercel: the project's Deployments, the previous production one, Instant Rollback. It takes seconds, since
nothing is built.

Know before you do it:

- **The Hobby plan goes back one deployment,** and that one may have the same bad code: a release and every
  `vercel redeploy` are deployments too. Look at its commit in Vercel first. If the good code is older, revert the
  bad commit on main instead.
- **Its environment variables come back with it.** A deployment keeps the values it was built with. If you have
  switched the AI off or replaced a key since then, the rollback undoes that. Check `/api/health` afterwards.
- **The database doesn't go back.** That's why migrations have to work with the older code.
- **The data may stop moving forward.** If the newer deployment had a new `GENERATOR_VERSION`, the older code
  leaves its days alone and adds none, so "today" falls behind until a newer deployment is up.
- **New deployments no longer reach production** until you promote one: merges to main, and redeployments too.

To go forward again, fix main, wait for its deployment, and promote it. That also switches the automatic
deployments back on:

```sh
vercel promote <deployment-url>
```

## Changing a variable

A deployment never sees a variable that changed after it was built, so there are always two steps, and a third after
a rollback:

```sh
vercel env update <NAME> --environment production    # it asks for the value
vercel redeploy <the-production-deployment-url>      # it prints the new one's URL
vercel promote <the-new-deployment-url>              # only if production was rolled back
```

Then look at `/api/health`. If it still shows the old state, the new deployment isn't the one that visitors get.

## Switching the AI off

For when something is spending money, or saying something, that it shouldn't. The explorer, its filters and
`/stats` go on working, and the ask bar says that the AI is off.

[Change](#changing-a-variable) `AI_ENABLED` to `false`, and check that `/api/health` says `enabled: false`.

- **If it can't wait for a build,** delete the key `lupa-prod-vercel` on
  [DeepSeek's platform](https://platform.deepseek.com/api_keys) first. Every live call then fails with `ai_failed`
  and costs nothing. Examples and stored answers still work. Lupa may count those calls all the same, because a
  failure doesn't always say what it used, and so use up its own budget for the day. The platform's usage page has
  the true figure. Afterwards it takes [a new key](#replacing-a-key), since a deleted one doesn't come back.
- **Only the exact value `true` switches it on,** so a typo switches it off.

## The budget is reached

**The day's** (`AI_BUDGET_DAILY_USD`, USD 0.50) starts again at midnight UTC, and **the month's**
(`AI_BUDGET_MONTHLY_USD`, USD 5) on the 1st. Until then live questions get a fixed message, and the examples, the
stored answers and the filters go on working. **It's meant to happen, and nothing needs doing.** To see why:

1. **`/stats`:** many questions, or few that cost a lot? The median and p95 say whether they got slower too.
2. **`ai_requests`:** the `cost_usd` of each request, with the query [above](#is-it-working). Money set aside by a
   request that died is counted as spent when the day closes, at 06:00 UTC, because nobody knows what it cost.
3. **DeepSeek's [usage page](https://platform.deepseek.com/usage):** it should show less than the ledger, which counts
   the price of peak hours at any time ([ADR 0020](adr/0020-deepseek-instead-of-claude.md)). It has the evals too. If
   there is still more than both explain, somebody else is using a key: [replace it](#replacing-a-key).

To raise a cap, [change the variable](#changing-a-variable). It counts from the next question on,
in the same day and month.

**Behind these caps there is only the balance.** DeepSeek takes the money from what was paid in, for the whole
account, and has no monthly limit to set. Keep as much there as may be lost, a few dollars, and top it up by hand. At
zero every live question fails with `ai_failed`.

## Replacing a key

The order is always the same: make the new one, [put it in place](#changing-a-variable), check, and only then revoke
the old one. **If a key has leaked, revoke it first** and accept that the feature is down until the redeploy.

Never paste a value into a command, where the shell's history keeps it. `vercel env update` asks for it.

| Key                            | Make a new one in                                                                                                                   | Check                                                                                                                                      | Also know                                                                                                   |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| `DEEPSEEK_API_KEY`             | [DeepSeek's platform](https://platform.deepseek.com/api_keys), named `lupa-prod-vercel`                                             | Ask something new on the page                                                                                                              | Previews have their own, `lupa-dev-vercel`, with `--environment preview`                                    |
| `DEEPSEEK_API_KEY_EVALS`       | The same place, named `lupa-dev-ci`; then the repository's secrets on GitHub                                                        | The Evals workflow from the Actions tab with `impl: real`, one model and `runs: 1`: with its defaults the fake answers, and any key passes | No deployment uses it                                                                                       |
| `TURNSTILE_SECRET_KEY`         | Cloudflare, the widget's Settings, Rotate Secret Key                                                                                | Ask something new on the page                                                                                                              | Both keys work for two hours. The site key stays the same                                                   |
| `CRON_SECRET`                  | `openssl rand -base64 32`                                                                                                           | Run the cron from Vercel's Cron Jobs: it says 200                                                                                          | At least 16 characters, or every call is refused                                                            |
| `IP_HASH_SECRET`               | `openssl rand -base64 32`                                                                                                           | Ask something new on the page                                                                                                              | At least 32 characters. Everyone's limits for the day start again                                           |
| `DATABASE_URL`                 | Neon Console: the project, its main branch, Roles, Reset password                                                                   | `/api/health`                                                                                                                              | `DATABASE_URL_UNPOOLED` too. The old password stops at the next connection, so have the redeploy ready      |
| `LUPA_PROGRAMMATIC_TOKEN`      | GitHub, a fine-grained token for this repository alone, with read and write on contents, pull requests and issues; then its secrets | The next push to main updates the release                                                                                                  | Expires after a year at most ([ADR 0015](adr/0015-release-please-token.md))                                 |
| `VERCEL_PREVIEW_CLEANUP_TOKEN` | Vercel, account settings, Tokens; then the repository's secrets on GitHub, for Actions and for Dependabot                           | The next closed pull request loses its previews                                                                                            | Without it the previews stay, and Neon runs out of branches ([ADR 0004](adr/0004-postgres-neon-drizzle.md)) |

Neon's documentation doesn't say whether a new password reaches Vercel's variables by itself. Look at both of them
after the reset, and update them by hand if they are still the old ones.

## Changing the model

The report decides, by a rule that was written before any result ([evals.md](evals.md#the-numbers-in-a-report)):

1. **Ask both splits on both models,** 3 times: `pnpm eval --impl real --max-cost 6`. It should cost about USD 3.
2. **Commit the report,** so that `/evals` shows why.
3. **Set the models it names** in `AI_MODEL_PARSE` (questions) and `AI_MODEL_EXPLAIN` (explanations), and
   [redeploy](#changing-a-variable). A model without a price in `src/core/pricing.ts` can't be counted, so with one every live question fails with a
   500, and `/api/health` says that the budget is `unknown`.
4. **Check** by asking something new: "How this was answered" names the model.

Stored answers belong to the model that gave them, so the new one starts without any. The recorded examples keep
the answers of the old one, and say so. To record them again, run
`pnpm examples:record --real --model <the-model-for-questions>`, since it doesn't read the variable, and merge the file it
writes.

**The model can also change by itself.** `deepseek-flash` is a name for the newest Flash, and DeepSeek moves it. So
after a change on [its list](https://api-docs.deepseek.com/updates), or a red monthly check, start at step 1.

When DeepSeek retires a model, every call to it fails with `ai_failed`. The way out is the same, or, in a hurry,
step 3 alone with the other one.

## Other things that break

- **The cron failed.** Vercel's Cron Jobs show it, and the answer names the step in `failed`. Each step runs even if
  another fails, and running it again does no harm. A day without it isn't urgent: opening the explorer brings
  the data up to date.
- **The evals of the 1st are red.** [evals.md](evals.md#on-github) says how to read them.
- **A dependency has a known hole.** `pnpm audit --prod` fails every pull request until it's fixed. Merge Dependabot's
  update, or pin the fixed version.
- **Somebody reports a vulnerability.** It arrives as a private advisory on GitHub ([SECURITY.md](../SECURITY.md)).
  Answer within a week.
