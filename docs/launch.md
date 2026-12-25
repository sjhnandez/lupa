# Launching

What is left between now and 1.0.0, in order, and who does it. The maintainer's steps need their accounts, keys
or hands (plan 0.3); Claude Code does the rest. Parts 1 and 2 don't wait for each other. Part 3 needs both.

`vercel` below stands for `pnpm dlx vercel@69.6.0`, run in this repository's folder.

## 1. The AI module and its numbers

| Step                                                                                                                                                                 | Who         |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| On [DeepSeek's platform](https://platform.deepseek.com/api_keys): pay in USD 10, make the key `lupa-dev-local`, and put it in `.env.local` as `DEEPSEEK_API_KEY`     | Maintainer  |
| Write `src/ai/` ([ai-contract.md](ai-contract.md)), until `pnpm test:contract --real` passes                                                                         | Maintainer  |
| Make the key `lupa-dev-ci`, and add it on GitHub as the repository secret `DEEPSEEK_API_KEY_EVALS`                                                                   | Maintainer  |
| Ask everything: `pnpm eval --impl real` ([evals.md](evals.md)). Put the results in the README with `pnpm readme:evals`, and merge both                               | Maintainer  |
| Record the 48 examples with the model that the report recommends for questions: `pnpm examples:record --real --model <model>`. Merge `data/examples/recordings.json` | Maintainer  |
| Put the report's two models in `AI_MODEL_PARSE` and `AI_MODEL_EXPLAIN`, for production                                                                               | Claude Code |

If the report misses the launch gate (plan 9.7), the launch moves a week. Nothing else in this list changes.

## 2. The address and the bot check

The domain is already on the Vercel project. It answers once its DNS record exists. **From then on the site is
public,** because Vercel's login covers every address but a custom domain. The AI is still off, so the explorer
works and the ask bar says why it doesn't. That makes this part safe to do early.

1. **Copy [`infra/cloudflare/lupa.tf`](../infra/cloudflare/lupa.tf)** into the Terraform configuration that manages
   the zone.
2. **Give its API token one more permission:** Account, Turnstile, Edit. Without it the widget fails with an
   authentication error, and the DNS record is made all the same.
3. **`terraform plan`** has to say `2 to add, 0 to change, 0 to destroy`. Anything else isn't Lupa's: stop and look.
   Then `terraform apply`.
4. **Enter both keys in Vercel,** from the Terraform folder. The secret goes from one program to the other without
   being shown:

   ```sh
   terraform output -raw lupa_turnstile_site_key | vercel env add NEXT_PUBLIC_TURNSTILE_SITE_KEY --environment production --no-sensitive --project lupa
   terraform output -raw lupa_turnstile_secret_key | vercel env add TURNSTILE_SECRET_KEY --environment production --sensitive --project lupa
   ```

5. **Tell Claude Code,** which redeploys production, since a deployment keeps the values it was built with, and
   checks the address, the certificate and `/api/health`.

## 3. Switching the AI on

1. **Maintainer:** look at DeepSeek's balance, which is the only limit behind Lupa's own
   ([runbook](runbook.md#the-budget-is-reached)). Then make the key `lupa-prod-vercel` and put it in place. This asks for
   the value: `vercel env add DEEPSEEK_API_KEY --environment production --sensitive`.
2. **Claude Code:** set `AI_ENABLED` to `true` and redeploy ([runbook](runbook.md#changing-a-variable)).
3. **Maintainer or Claude Code,** on https://lupa.superseb.xyz:

   | Check                                                                           | Good                                                                         |
   | ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
   | `/api/health`                                                                   | `database` is `ok`; `ai` is `real`, configured and enabled; budget available |
   | Every example, in both languages and on both datasets                           | "Recorded answer", and nothing spent                                         |
   | A question of your own                                                          | An answer, with its model and cost                                           |
   | An example and a question of your own, with `challenges.cloudflare.com` blocked | The example is answered. The question isn't                                  |
   | [The kill switch](runbook.md#switching-the-ai-off), then on again               | `enabled: false`, and the ask bar says that the AI is off                    |
   | The browser's console, on every page                                            | No errors                                                                    |
   | The response headers                                                            | The ones in [threat-model.md](threat-model.md)                               |

4. **Maintainer:** the 30 minutes with a screen reader ([the script](qa/screen-readers.md)), if they aren't in its
   log yet. They don't need the launch, or the AI.

5. **Maintainer:** film the README again, now with the real AI: `pnpm readme:media --url https://lupa.superseb.xyz`. It
   asks one question and one explanation live, for a cent or two. It opens browser windows, so run it on a computer
   with a screen. If Cloudflare shows its check in one, complete it there: the film waits, and leaves it out.
6. **Claude Code:** take the notes about demo mode and the launch out of the README.

## 4. Releasing 1.0.0

1. **Claude Code** goes through the checklist of [the plan](plan.md#16-launch-checklist) in
   [#45](https://github.com/sjhnandez/lupa/issues/45), with a link or a number for each item.
2. **Claude Code** merges a pull request whose commit message ends with `Release-As: 1.0.0`. release-please then
   proposes 1.0.0 instead of the next 0.x, and merging that releases it.
3. **Maintainer:** merge the case study on the profile site.
