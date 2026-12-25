# ADR 0010: The maintainer writes src/ai/; models are chosen by a written rule

- **Status:** Accepted
- **Date:** 2026-12-13
- **Plan:** sections 0.1, 0.2, 3 (Commit identity, Authorship, Production model), 8, 9.6, 11.5, 11.7

## Context

Lupa is a portfolio project about LLM integration and AI-assisted development. The README's
"who wrote what" has to be verifiable, and the production model has to be justified by
measurement rather than taste.

## Decision

**Authorship boundary.**

- `src/ai/` (the prompts, the API calls, the tool loop, repair, streaming, error mapping and
  the trace) is written by the maintainer by hand. Claude Code generates everything else, including
  the contract in `src/ai-contract/`, the fake, the guards that call the module, and the evals
  that measure it.
- M0 created `src/ai/index.ts` as a one-line stub re-exporting the fake, and only then added the
  enforcement:
  - `.claude/settings.json` denies Edit and Write under `src/ai/`;
  - a PreToolUse hook blocks shell commands that would write there (tested in
    `test/claude-hooks.test.ts`);
  - the `authorship` CI job fails when a pull request touching `src/ai/**` contains a commit with
    a `Co-Authored-By: Claude` trailer, or when a commit on main after the `ai-handover` tag
    touches `src/ai/**` with that trailer. Before that tag existed (it was created at the end of
    M3, in M3.7), the job reported that enforcement hadn't started and passed, because the M0 stub
    itself was committed with the trailer. Since then the job fails a clone without the tag, and a
    tag that no longer points at the handover commit (`HANDOVER_COMMIT` in
    `scripts/authorship-lib.ts`), so that neither a checkout that drops the tags nor a tag moved to a
    later commit can turn the check off.
- Commits use the maintainer's GitHub handle with its no-reply address. Claude's commits end
  with the co-author trailer; the maintainer's `src/ai/` commits don't.

**Model selection (plan 9.6).** The latest eval report recommends a model per route by a fixed
rule: for parse, among models within 3 points of the best test pass^3 and with p95 latency
≤ 4,000 ms, the cheapest per question; for explain, among models with ≥ 98% verified and p50
time to first text ≤ 1,500 ms, the cheapest. If none qualifies, the best pass^3, flagged.
Production's `AI_MODEL_PARSE` and `AI_MODEL_EXPLAIN` follow the recommendation; until the first
report they are `deepseek-flash` ([ADR 0020](0020-deepseek-instead-of-claude.md); before it, `claude-opus-5-5`).

## Consequences

- `git log -- src/ai` and the authorship job show who wrote the AI module.
- The build session can review the module (`/review-ai`, comments only) but never fix it
  directly, so AI-module fixes wait for the maintainer.
- Cost and latency count as much as accuracy in the model choice, and the choice is reproducible
  from the committed report.

## Alternatives considered

- **Trusting a convention without enforcement:** not verifiable by a reader of the repository.
- **Choosing the most capable model:** ignores the USD 5 a month budget and the latency targets.
