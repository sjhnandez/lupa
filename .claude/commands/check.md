---
description: Run every local gate (pnpm check) and fix what fails
---

Run `pnpm check`. It runs, in order: types, lint, formatting, the message catalogues, unit tests
with coverage, component tests, the contract tests and the evals on the fake AI, the authorship
check, Storybook tests, integration tests (Docker), the production build, the bundle budget,
end-to-end tests in every browser, visual tests (Docker), Lighthouse, and the secrets and
dependency audit. It stops at the first failure.

When a gate fails:

1. Read the failure output in full and find the cause. Don't skip, disable or loosen a gate,
   threshold, budget or test to make it pass.
2. Fix the cause, then run `pnpm check` again from the start.
3. If two fixes for the same gate have both failed, stop fixing and suspect what they shared.
   Write down the one sentence both assumed ("the test waits for the right event", "the
   baseline was taken on this data"). Find an observation that would come out differently if it
   were false, make it, and look at how the failures are spread, not only how big they are.
   Write the next fix only once that sentence is tested. (From pstack's attack-the-premise
   principle, https://github.com/cursor/plugins/tree/main/pstack, MIT, copyright 2026 Lauren
   Tan.)
4. If a visual baseline changed on purpose, update it with `pnpm test:visual:update`, look at the
   new images, and say which ones changed and why.
5. If a gate can't pass on this machine for a reason outside the code (for example WebKit missing
   system libraries), say exactly which gate and why, and what the maintainer needs to run.

Finish with a one-line result per gate.
