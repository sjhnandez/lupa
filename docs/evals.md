# Evals

The evals measure the AI module, `src/ai/`: how often it understands a question, whether its explanations can be
trusted, how fast it is and what it costs. They choose the model that production uses. The last report is
on the app's `/evals` page.

- **To run them,** start at [How to run them](#how-to-run-them).
- **To change a prompt,** read [The two splits](#the-two-splits) first.
- **Why the runner works as it does** is in [ADR 0019](adr/0019-how-the-eval-runner-works.md).

## Method

There are two suites. Every case has a fixed date, a language and a dataset, and says which rule makes its
expected answer the right one.

| Suite     | Cases                                           | The module gets           | Its answer is right when                            |
| --------- | ----------------------------------------------- | ------------------------- | --------------------------------------------------- |
| `parse`   | 120: 60 in each language and 60 on each dataset | a question                | it gives the expected result, asks back or declines |
| `explain` | 24: 12 in each language and 12 on each dataset  | the facts about an answer | the text is true, short and to the point            |

**Queries are graded by what they return, not by how they are written.** The expected query and the one that
came back both run on the [reference engine](../src/core/engine.ts), over the data as of the case's date, and
the results are compared. "Last month" and the same dates written out are both right. When the results
differ, the report lists the fields where the queries do.

The other checks, all in [`evals/graders/`](../evals/graders):

- **Asking back:** about the right thing, with 2 to 4 valid options. If the case names an option, one of
  them has to give its result.
- **Declining:** for one of the reasons that the case accepts.
- **Explanations:** every number is in the facts, the main figure is there as it was formatted, the language is
  the reader's, there are at most 2 sentences and 60 words, and nothing is advice.
- **Limits:** at most 3 API calls and 15 seconds for a question, 2 calls and 30 seconds for an explanation.
- **Errors:** a run that ends in one fails, also when the cause is outside the module, such as a rate limit. The
  report gives the error's code.

No model grades another. Every check is code, so the same answer always gets the same grade.

### The numbers in a report

| Number                 | What it says                                                                                   |
| ---------------------- | ---------------------------------------------------------------------------------------------- |
| Pass rate              | The share of runs that were right                                                              |
| pass^3                 | The share of cases that were right in all 3 runs: whether an answer can be relied on           |
| Precision and recall   | Of the times it asked back (or declined), how many were due; and of those due, how many it did |
| Tool use               | How often it looks a merchant up when the question names one, and when it doesn't              |
| Repair and error rates | How often it had to fix its own answer, and how often it ended in an error                     |
| Latency                | p50 and p95 for each answer, and for explanations the time to the first text                   |
| Cost                   | The mean per question, from the tokens and [`pricing.ts`](../src/core/pricing.ts)              |

The rule that recommends a model and the gate for the launch were written before any result
([plan](plan.md), 9.6 and 9.7). [`recommend.ts`](../evals/recommend.ts) applies both.

### What checks the evals

Evals that can't fail say nothing, so two kinds of fakes go through the same graders on every pull request:

- **The oracle** knows every answer and has to score 100%.
- **Five mutants** are each wrong in one way: they drop a filter, flip the sort, pick the wrong period, ignore
  exclusions, or answer what they should turn down. Each has to fail on the cases it gets wrong, and on no
  others ([`mutants.test.ts`](../evals/mutants.test.ts)).

## How to run them

```
pnpm eval                                      # the fake, on every case: free, about 2 seconds
pnpm eval --impl real --split dev --runs 1 --models deepseek-flash
```

The first is part of `pnpm check` and of CI. The second calls the DeepSeek API, so it is the maintainer's to run.
It needs Docker, for a database to look merchants up in, and reads the key from `.env.local`.

| Flag                          | Default           | What it does                                                                                                   |
| ----------------------------- | ----------------- | -------------------------------------------------------------------------------------------------------------- |
| `--impl fake\|real\|auto`     | `fake`            | Who answers. `auto` is the real module, or the fake while `src/ai/` is the stub                                |
| `--suite parse\|explain\|all` | `all`             | Which suite                                                                                                    |
| `--split dev\|test\|all`      | `all`             | Which split                                                                                                    |
| `--models <id>,<id>`          | both              | Which models. `recommended` asks the ones that the last real report recommends, or else the app's own defaults |
| `--runs <n>`                  | 3; 1 for the fake | How many times to ask each case                                                                                |
| `--max-cost <usd>`            | `3.00`            | It won't start if it expects to cost more, and stops before it does                                            |
| `--tags <tag>,<tag>`          | every tag         | Only the parse cases with one of these tags                                                                    |
| `--sample <n>`                | every case        | Only `n` cases, as many of each tag as of the others                                                           |
| `--concurrency <n>`           | 4                 | How many questions at once                                                                                     |
| `--write`                     | off               | Writes the fake's report too                                                                                   |
| `--gate`                      | off               | Fails when a real run misses the launch gate, or can't tell                                                    |

### Reports

A real run writes `evals/reports/<date>-<commit>.json` and the same as Markdown. `latest.json` is what `/evals`
shows. Once there is a full comparison, only another one replaces it: every case, at least two models and 3
runs, all the way to the end. **A new report is on the page after it is committed and deployed.**

### On GitHub

[`evals.yml`](../.github/workflows/evals.yml) runs them in three ways:

| When                                   | What it asks                                                                | At most  |
| -------------------------------------- | --------------------------------------------------------------------------- | -------- |
| A pull request gets the `evals` label  | 20 dev cases once, on the recommended models. The report comes as a comment | USD 0.50 |
| The 1st of each month                  | The test split 3 times, on the recommended models, held to the launch gate  | USD 2    |
| Someone starts it from the Actions tab | What the inputs say. The fake answers unless `impl` is `real`               | An input |

- **The key** is the repository secret `DEEPSEEK_API_KEY_EVALS`. While `src/ai/` is the stub, the label and the monthly
  check ask the fake and need none. The money comes from the same balance as the app's
  ([ADR 0020](adr/0020-deepseek-instead-of-claude.md)), so look at it before a long run.
- **The report** is on the run's own page, and an artifact keeps it for 90 days. It isn't committed, so `/evals`
  doesn't change.
- **To ask again** on the same pull request, take the label off and put it back on. Pushing doesn't.
- **A red monthly check** means that the launch gate was missed or that the run couldn't tell. Read the report
  first: in 8 explanations asked 3 times, one wrong number is enough. If every question ended in an error, look at
  the key. If there is no report, the run asked nothing, most likely because of [its cap](#what-it-costs).
- GitHub switches the monthly run off after 60 days without activity in the repository. The Actions tab switches
  it on again.

### What it costs

| Run                        | On Flash, the app's default | On V4 Pro |
| -------------------------- | --------------------------- | --------- |
| The label's 20 cases, once | USD 0.03                    | USD 0.11  |
| The dev split, once        | USD 0.14                    | USD 0.51  |
| The test split, 3 times    | USD 0.21                    | USD 0.76  |

The full comparison, with every case 3 times on both models, comes to USD 2.92, so close
to the default cap that it could stop just before the end, and then it recommends nothing. Give it room: `--max-cost 6`.

These are guesses from typical token counts ([`estimate.ts`](../evals/estimate.ts)), at the prices of DeepSeek's
peak hours. Outside them the bill is half. **How much a model thinks is the part nobody knows yet,** and it is
most of the cost. If a run reaches its cap it stops, and the report says that it is incomplete. For the models
in `latest.json`, once that is a real report, the runner goes by what their questions
cost.

## The two splits

| Split  | Cases                | For                                                         |
| ------ | -------------------- | ----------------------------------------------------------- |
| `dev`  | 80 parse, 16 explain | Working on the module: read them, run them, learn from them |
| `test` | 40 parse, 8 explain  | The launch report and the monthly check, and nothing else   |

A prompt gets better at the questions it was tuned on. Only questions that played no part in that can
say how it does on a visitor's. **The test split is in this repository, so nothing but discipline holds it out:**

- Run the test split only for the launch report and the monthly check. A later comparison that is to choose the
  model again counts as a new launch report. Without `--split`, a run asks both splits, so say `--split dev`
  while you work.
- Don't change a prompt, an example or a rule because of a test case that failed. Look for the same mistake in
  the dev split, or write a dev case that shows it, and work on that one.
- Don't put test questions, or close variants, in a prompt.
- If a test case turns out to be wrong, fix the case and say so in the pull request. If a prompt has been
  tuned on it, move it to `dev` and write a new one.

Every report says which split it ran on, and only a run with the test split recommends a model.

## Adding or changing a case

The cases are YAML, in `evals/cases/<split>/`: a file for each language and dataset, and one for the
explanations.

```yaml
- id: en-us-restaurants-last-month
  split: dev
  tags: [filter-basic, period, aggregate]
  locale: en
  dataset: us
  today: 2026-11-18
  question: How much did I spend on restaurants last month?
  expect:
    kind: query
    spec:
      v: 1
      filters:
        period: { type: relative, unit: month, offset: -1 }
        categories: { include: [restaurants] }
        direction: out
      view: { kind: total, metric: sum }
  why: "'Spend' is money out, and 'last month' is the whole of the previous month."
```

1. **Start from the rule.** The expected answer follows from the
   [interpretation rules](interpretation-rules.md), and `why` says which one. If no rule decides it, the rules
   change first, in the same pull request.
2. **Choose a date** from the five in [`cases.ts`](../evals/cases.ts), preferably one where the rule is easy
   to get wrong, such as a month's first day.
3. **Put the tag it is really about first.** The counts of plan 9.1 go by the first tag. Add the others that fit.
4. **List the names to look up** in `mentions`, as the question writes them, if it names a merchant.
5. **Keep the counts.** [`cases.test.ts`](../evals/cases.test.ts) checks them for each split, tag, language and
   dataset. To add a case, replace one, or change the counts there and in this document.
6. **Run `pnpm test:unit` and `pnpm eval`.** The tests also check that the case can fail: that it finds
   something, and that the result changes when any of its filters is missing.

An `id` stays the same once a report names it. An explain case has a `spec` instead of a question and an expected
answer: what the text has to say follows from the result.
