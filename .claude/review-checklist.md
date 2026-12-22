# Review checklist

What `/code-review` and the reviewer agents check on every pull request, on top of CLAUDE.md's
rules. Each item is a mistake that has happened here or is easy to make here. Report only real
defects shown by the diff and the code around it; no findings is a valid result.

Adapted from the pre-landing review checklist in gstack (https://github.com/garrytan/gstack, MIT
License, copyright 2026 Garry Tan), keeping only what fits this code.

## Gate integrity

A gate is anything that would have made this change fail: a test, an assertion, a budget, a
threshold, a timeout, a lint rule, a type check, a CI job, an axe rule, a visual baseline.

- Read every hunk that removes, skips or loosens one: `it.skip` or `.only`, a deleted assertion,
  a raised timeout or retry count, an `eslint-disable` or `@ts-expect-error`, an axe rule turned
  off, a regenerated screenshot, or a change to a number such as the 175 KB first-load budget,
  coverage at 90% of lines, mutation at 70%, 300 ms at p95 or the Lighthouse scores.
- For each, ask: does this silence the failure the gate was added for, or does a measurement or
  decision in this diff justify it? A commit message saying so isn't the measurement.
- A gate finding is never a silent fix in either direction: the pull request description names the
  gate, the measurement or cause that justifies the change, and what was decided.
- A change and the baselines it regenerates are one finding, not one per file.
- A fix for a flaky test that touches only the test (a longer wait, a retry, a looser assertion)
  needs the cause. Waiting longer for the wrong signal hides the bug.

## Siblings

A finding is a pattern, not a line (AI log, 2026-12-16, "The same bug, fixed in one place only").
Before rating it, search for the same pattern everywhere else: every route, every guard, every
keyboard handler, every view kind, both message catalogues, the fake and the real module. Rate
it by the worst one and list the others under the same finding.

## Guards, caches and money

- The guard order in plan 7.8 is part of the contract. A new cache, shortcut or early return in
  front of a guarded or metered call must name every check a hit skips: the kill switch,
  Turnstile, the per-IP and global limits, the budget reserve. Skipping one is a trust-boundary
  bug unless plan 7.8 allows it: recorded examples and cache hits come before Turnstile, the
  limits and the budget by design (steps 3 and 4), and never before the kill switch.
- Anything that spends money (an AI call, a retry, a loop over calls) has a cap and settles the
  budget on every path, including errors, aborts and timeouts.
- Errors are never cached. Writes that a visitor can repeat without limit (rows in `ai_requests`,
  cache entries) have a limit too.
- A limit on a stream belongs to the whole stream, not to each read.

## Values that must reach every consumer

When a diff adds a value (a view kind, a filter, a metric, a breakdown dimension, an `AiError`
code, an outcome kind, a URL parameter, a message key) or widens what an input accepts:

- Read every place that switches on, filters by, encodes, describes or displays that kind of
  value, including code outside the diff: `validateSpec`, `describeSpec`, the compiler, the
  reference engine, the URL encoding, the charts and their tables, the AI contract and the fake.
- Both `messages/en.json` and `messages/es.json` have it.
- A `switch` or `if` chain must not send the new value to a wrong default.

## AI output at the boundary

- Everything the model returns is untrusted until it's parsed: Zod first, then `validateSpec`
  against the dataset's catalogue. Nothing from the model reaches SQL, the URL or the page
  without that.
- Model text is never rendered as HTML. Numbers in Explain come from code and pass the number
  check, or the text is hidden.
- Tool inputs are validated before use, and the tool stays read-only.

## Dates and windows

- "Today" comes from the app's clock (`appClock` in `src/server/clock.ts`, which end-to-end tests
  fix with `LUPA_TODAY`) or is passed in, never from a `new Date()` deep in the code.
- Check the edges the plan defines: week starts, month and year ends, the month in progress,
  548 days, a comparison against a period with no data, the rolling window moving forward only.
- Related features must agree on the window: one counting by day and another by month for the
  same data is a bug.

## Tests

- A test reaches elements by role, label or test id, not by pressing Tab or an arrow key a
  counted number of times. Keep a counted loop only when the count is what's being tested, and
  say so in the test's name.
- A regression test fails on the old code, for the right reason, before it passes on the fix.
- The test-reviewer agent covers the rest.

## Repository conventions

- New files use the tools the repository already has for the same job: scripts in TypeScript
  run by Node, not a second runner or shell scripts beside them.
- Modules that Node scripts import (`src/core`, `src/data`, `src/db`) use relative imports with
  `.ts` extensions.
- CI actions stay pinned by SHA, and tools at exact versions.

## Don't flag

- Harmless redundancy that reads more clearly.
- "Add a comment explaining this threshold": thresholds change; the ADR or plan says why.
- "This assertion could be tighter" when it already covers the behaviour.
- Error handling the caller, the route or the framework already owns.
- A possible `null` that a check in scope already narrows.
- Length on its own: an exhaustive `switch`, a config object or a table of test cases.
- Hard-coded values in tests, fixtures and docs examples.
- `Math.random()` where nothing depends on it being unpredictable: jitter, sampling.
- Anything the diff already fixes. Read all of it first.
