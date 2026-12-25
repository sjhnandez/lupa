# ADR 0019: How the eval runner works where the plan leaves room

- **Status:** Accepted
- **Date:** 2026-12-22
- **Plan:** follows 9.3, 9.4, 9.6 and 9.7; departs from 9.4 on what a run on the fake writes and on when
  `latest.json` changes

## Context

Plan 9.4 describes `pnpm eval` for the real module: it estimates, asks, grades and writes a report. The
same command also runs on the fake in every `pnpm check` and every pull request (plan 9.5), where its
answers are known and say nothing about a model. Some things the plan needs have no flag in 9.4: the
smoke run of 20 cases, and "the recommended model" that the workflow asks.

## Decision

- **The fake writes nothing unless asked.** "Each run writes" a report would leave every `pnpm check` with
  changed files. `--write` writes one. Runs of the real module always write.
- **`latest.json` keeps the last full comparison.** The plan has each run update it, but a run on the dev
  split would then take away what the last sweep recommends, and `--models recommended` with it. A full
  comparison gives way only to another; before there is one, any real report replaces the fake's and other
  real ones. Every run still has its own `<date>-<sha>.json`.
- **The cap holds during the run too.** Before each question the runner adds what the finished ones cost to
  what those under way should; if the next could go over `--max-cost`, it stops, and the report says it is
  incomplete. The estimate alone would trust the last report's costs.
- **Two additions to the flags.** `--sample <n>` takes `n` cases, as many of each tag as of the others.
  `--models recommended` asks the models of the last real report and, until there is one, the app's
  defaults.
- **Only a run that can tell recommends:** the real module, at least two models, every case, the test split,
  at least 3 runs, not stopped at the cap, and no model that ended every question in an error. Otherwise
  `recommended` is null. One model alone would always be within 3 points of the best, itself, and with a key
  that doesn't work all would tie at zero. A model that passed nothing is never recommended.
- **What each rule reads.** Parse's reads the test split. Explain's reads every case of the run, since 8 are
  too few for a rate of 98%. The launch gate reads the recommended models or, when a run has only one, that
  one, which is what the monthly check needs.
- **Real runs look merchants up in Postgres,** in a container of their own, because the ranking is part of
  what is measured. The fake uses the search in memory, so it needs no Docker.
- **The graders compare slightly more than 9.3 lists.** The metric must match in every view that has one, and
  so must "Other", because the reader sees both. A list's order counts when the expected query has a sort or
  a limit.
- **The main figure of a list with a limit** can be its first amount. `facts.main` is how many transactions
  match, and "my 10 biggest purchases" doesn't ask that.
- **The report's schema is in `src/server/eval-report.ts`,** because the /evals page reads what the runner
  writes. A grader's findings are codes, so that the page can say them in both languages.
- **GitHub runs the same command** ([`evals.yml`](../../.github/workflows/evals.yml), plan 9.5) with two flags
  that the plan doesn't have:
  - `--impl auto` asks the real module once it is written, and the fake while it is the stub. The label and the
    monthly check use it, so they work before S1 as a dry run instead of failing every month.
  - `--gate` fails a run that misses the launch gate, or that can't tell. Hardly anyone opens a green scheduled run,
    so a monthly check that only wrote its numbers down would go unread.
- **The label asks once.** Later pushes don't ask again, because each time costs money; taking the label off and
  putting it on does.
- **Reports don't count as changed files.** A report says whether it ran on uncommitted changes (`dirty`). The
  reports of earlier runs, not committed yet, would otherwise mark every later one.

## Consequences

- `pnpm eval` takes about 2 seconds on the fake, so it can be a gate.
- Two queries that both find nothing pass as the same answer. Only one case expects no result, and
  `evals/cases.test.ts` keeps it that way.
- The full sweep is expected to come to just under the default cap of USD 3, since the models are DeepSeek's
  ([ADR 0020](0020-deepseek-instead-of-claude.md)). A run that stops at its cap recommends nothing, so this one is
  started with `--max-cost 6`. On Claude's models it was USD 8–10.
- On the test split the monthly check has 8 explain cases, 24 runs, so one text with a wrong number is enough to
  miss 98%. A red check is a reason to read its report, not yet to change the model.
- **The monthly check can start before there is a real report.** Any model within the launch gate's costs fits under its
  USD 2, with USD 1.32 at most, and so do both of DeepSeek's at the guessed token counts.
- A call that fails without saying what it used counts as its estimate, as the budget does (ADR 0008).

## Alternatives considered

- **Writing the fake's reports to a folder that git ignores:** no departure from 9.4, but files nobody reads,
  and the page needs one of them committed until there is a real one.
- **Comparing specs instead of results:** simpler, but "last month" and the same dates written out are both
  right, and a grader that says otherwise teaches the prompt to please it.
- **The in-memory search for real runs too:** no Docker, but it has no trigrams, so misspelled merchants
  would be graded on a search that production doesn't have.
