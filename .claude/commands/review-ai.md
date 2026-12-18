---
description: Read-only review of src/ai/ against the contract, the rules and the last eval report, posted as PR comments
argument-hint: <PR number>
---

Review the maintainer's AI module in pull request #$ARGUMENTS. **Read only:** never create, edit,
move or delete anything under `src/ai/` (CLAUDE.md, plan 0.2 rule 1), never call the Claude API,
and never write prompt text meant to be pasted in. Suggest; don't write the maintainer's code.

1. Read the PR's diff for `src/ai/` (`gh pr diff $ARGUMENTS`), then the whole module as it stands.
2. Read what it must meet: `docs/ai-contract.md`, `src/ai-contract/`, `docs/interpretation-rules.md`,
   `docs/plan.md` sections 7.8, 7.9 and 8.2–8.4, and the latest report in
   `evals/reports/latest.json` (its failures and per-tag results).
3. Run the fake-mode checks that touch the module: `pnpm typecheck`, `pnpm lint`,
   `pnpm test:contract` (once it exists, M3). Never run anything in real mode.
4. Review against S1–S3 and section 8.3: schema-constrained output; at most 3 API calls for parse
   and 2 for explain; abort within 2 s; at most one repair, then `invalid_output`; each API
   failure mapped to its own `AiError` code (no catch-all); every call and tool call in the
   trace; refusals detected by `stop_reason` before content is read; tool inputs validated before
   use; prompt caching visible as cache reads; unit tests for repair, error mapping and the
   number check. Tie eval failures to the code that causes them where you can.
5. For the change in the module you trust least, follow `/blast-radius`: find the one fact it's
   safe because of and take it as far as you can without real mode. In fake mode the module's
   code runs only in the tests the maintainer wrote for it (`pnpm test` picks them up, if there
   are any); `pnpm test:contract` runs the contract on the fake, not on the module. Without such
   a test, a fact gets no further than pointing at the line and walking the bad case. Say how
   far each fact got, and suggest the test that would take it further.
6. Post the findings as review comments on the PR: inline where a line is at fault
   (`gh api repos/sjhnandez/lupa/pulls/$ARGUMENTS/comments`), and a summary with
   `gh pr review $ARGUMENTS --comment`. Never approve or request changes; the maintainer decides.

Each comment: what you saw, why it matters (contract clause, rule or eval case), and a
suggestion in words. Say plainly what is good, too.
