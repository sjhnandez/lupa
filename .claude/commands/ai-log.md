---
description: Add an entry to the AI log (docs/ai-log.md)
argument-hint: <short description of the mistake>
---

Add an entry to `docs/ai-log.md` (plan 11.6) for: $ARGUMENTS

The AI log records every substantive mistake the AI made while building Lupa. Use the format
already in the file, newest entry first:

- **Date** and the PR or commit it happened in.
- **What was wrong:** the mistake itself, concretely (the wrong code, claim or decision).
- **How it was caught:** a test, a gate, a review comment, an eval, or the maintainer. Name it.
- **Fix:** what changed.
- **Lesson:** what to do differently, in one sentence. If the lesson is a rule worth keeping,
  propose the CLAUDE.md change in the same PR.
- **Enforced by:** what now fails if the mistake comes back: the test, lint, type, hook or CI
  job, by name (`src/components/charts/charts.test.tsx`). If nothing can check it, write
  "nothing: a judgement call" and the CLAUDE.md rule that covers it. Before writing a new entry,
  look for an older one with the same cause: a second entry with "nothing" means the class is
  due for `/correct`.

Be specific and honest; don't soften it. A trivial typo caught by Prettier isn't substantive; a
wrong assumption about an API, a test that couldn't fail, or a bug that reached review is.

At the end of a milestone, run `pnpm retro --since <the milestone's first day>` and read what
it lists: files changed in many commits, fixes to code changed just before, and reverts. Each is
a clue, not a verdict; log the ones that were mistakes nobody wrote down.
