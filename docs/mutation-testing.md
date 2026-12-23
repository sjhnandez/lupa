# Mutation testing

Coverage says which lines the tests run. It doesn't say whether a test would notice if a line were wrong.
[StrykerJS](https://stryker-mutator.io) finds out: it makes one small change to the code at a time (a mutant), such as
`<` to `<=` or a text to an empty one, and runs the tests that reach it. If one of them fails, the mutant is killed. If
none does, it survives, and either a test is missing or the change makes no difference.

It covers `src/core`, `src/server` and `src/db/reason.ts`. Each part has to score at least 70% (plan 10.1).

## Running it

On GitHub, `mutation.yml` runs it every Monday, by hand, and on pull requests with the `mutation` label. That is the
place for all of it: at Stryker's usual concurrency it needs more memory than a laptop has to spare. It isn't a required
check, so a score below 70% shows as a failed run and blocks nothing. Look at the last run at the end of each
milestone.

The files are split into parts that run side by side, listed in `stryker.config.mjs`:

| Part       | What is in it                                                      | Tests it runs        |
| ---------- | ------------------------------------------------------------------ | -------------------- |
| `words`    | the sentences, facts and formats of `src/core`                     | unit                 |
| `numbers`  | `numbers.ts`, which checks every number in an explanation          | unit                 |
| `queries`  | from a query to its answer                                         | unit                 |
| `core`     | the rest of `src/core`                                             | unit                 |
| `server`   | `src/server`, and why a database call failed                       | unit                 |
| `database` | the SQL compiler, the AI routes and what they share, `/stats`' SQL | unit and integration |

`database` starts a Postgres for each test file, so it needs Docker. One that doesn't start fails its tests, which
Stryker takes for a mutant caught. So `scripts/mutation-check.ts` then reads the report, and fails if that happened.

Locally, run one file at a time, with little else going on:

```sh
pnpm mutation --mutate src/core/period.ts --concurrency 2
MUTATION_PART=database pnpm mutation --mutate src/server/ask.ts --concurrency 2
```

The report is `reports/mutation/index.html`. Name the part for a file of the `database` part: without it, only unit
tests run, and nearly everything in the file survives.

## Scores

On 2026-12-23, [run 51444041633](https://github.com/sjhnandez/lupa/actions/runs/51444041633) made 3,199 mutants that
compile. The tests caught 3,127 of them, 97.7%, and the 72 that are left are explained below.

| Part       | Score | Left |
| ---------- | ----- | ---- |
| `words`    | 97.9% | 19   |
| `numbers`  | 96.8% | 14   |
| `queries`  | 94.7% | 20   |
| `core`     | 99.1% | 6    |
| `server`   | 99.0% | 4    |
| `database` | 97.9% | 9    |

## When a mutant survives

1. Ask what a visitor would see if the mutant were the code. If that is anything at all, write the test, and see it fail
   on the mutant.
2. If nothing, see whether the code can go. Several survivors were checks that did nothing, such as a filter for values
   that had already been filtered.
3. If it has to stay, say why in the list below. `test/mutation.test.ts` checks that the code named there still exists.

Don't turn a mutant off with a `Stryker disable` comment: that hides it from the next reader of the report, whatever
the code has become by then.

## The ones that make no difference

**Fallbacks for a value that is always there.** TypeScript doesn't know that an index is in range or that an id is in
the catalog, so the code names a fallback that is never used.

| File                       | Code                                                                   |
| -------------------------- | ---------------------------------------------------------------------- |
| `src/core/compile.ts`      | `(WEEKDAYS[Number(key) - 1] ?? text(key, 'key'))`                      |
| `src/core/engine.ts`       | `?? ''`                                                                |
| `src/core/edit-spec.ts`    | `parents.has(included[0] ?? '')`                                       |
| `src/core/format.ts`       | `groups[0] ?? ''`                                                      |
| `src/core/format.ts`       | `[whole = '', fraction, ...rest]`                                      |
| `src/core/numbers.ts`      | `?? ''`                                                                |
| `src/core/numbers.ts`      | `{ word: '', start: 0 }`                                               |
| `src/core/numbers.ts`      | `const date = (month = '', first = ''`                                 |
| `src/core/numbers.ts`      | `[, n, word = '']`                                                     |
| `src/core/result.ts`       | `formatBucket(bucket.start, view.bucket, range, locale, dataset) : ''` |
| `src/server/rate-limit.ts` | `const [first = ''] = (header ?? '').split(',')`                       |
| `src/server/rate-limit.ts` | `[head = [], tail = []]`                                               |

**Ties and limits where both sides give the same.** `<` and `<=` differ only when two values are equal, and here equal
values lead to the same result, or can't occur.

| File                   | Code                                  | Why                                                 |
| ---------------------- | ------------------------------------- | --------------------------------------------------- |
| `src/core/compile.ts`  | `a.id < b.id`                         | no two ids are equal                                |
| `src/core/compile.ts`  | `a.name < b.name`                     | equal names have been dealt with just before        |
| `src/core/contrast.ts` | `s <= 0.04045`                        | no 8-bit color has exactly that value               |
| `src/core/encode.ts`   | `a < b`                               | an object has no key twice                          |
| `src/core/engine.ts`   | `r.amountMinor < 0`                   | adding zero changes no sum                          |
| `src/core/engine.ts`   | `r.amountMinor > 0`                   | the same                                            |
| `src/core/format.ts`   | `Math.abs(major) >= 1000`             | exactly 1,000 is written the same either way        |
| `src/core/numbers.ts`  | `i < words.length`                    | one step further finds no word                      |
| `src/core/numbers.ts`  | `j < words.length`                    | the same                                            |
| `src/core/numbers.ts`  | `Math.abs(fact.value - value) < 1e-6` | no two numbers in a text are exactly that far apart |
| `src/core/period.ts`   | `period.from > ctx.today`             | a range from today to today comes out the same      |
| `src/core/query.ts`    | `range.from > data.from`              | equal days: either one is the first                 |
| `src/core/query.ts`    | `range.to < data.to`                  | the same for the last                               |
| `src/core/query.ts`    | `b.maxMinor > a.maxMinor`             | equal amounts: either one is the largest            |

**Code that can say one thing in two ways.**

| File                        | Code                                | Why                                                                          |
| --------------------------- | ----------------------------------- | ---------------------------------------------------------------------------- |
| `src/core/describe.ts`      | `feminine`                          | the English tables have it to match the Spanish ones, and never read it      |
| `src/core/describe.ts`      | `one: 'day'`                        | one day is always "today" or "yesterday"; the same for `one: 'día'`          |
| `src/core/describe.ts`      | `kinds.length > 1`                  | one kind has been dealt with just before                                     |
| `src/core/edit-spec.ts`     | `filters.categories?.include ?? []` | a list with one unknown category isn't a parent, just as an empty one        |
| `src/core/edit-spec.ts`     | `view.by !== undefined`             | what follows treats undefined and null alike                                 |
| `src/core/engine.ts`        | `'desc'`                            | anything but "asc" is descending                                             |
| `src/core/engine.ts`        | `sign * `                           | the sign is 1 or −1, so dividing by it is the same                           |
| `src/core/engine.ts`        | `['sun', ...WEEKDAYS.slice(0, 6)]`  | a day that isn't found comes first too, and a second Sunday is never reached |
| `src/core/engine.ts`        | `[...WEEKDAYS]`                     | without it all days tie, and ties go from Monday to Sunday                   |
| `src/core/facts.ts`         | `/^el /`                            | the label has "el " only at the start; so do the two in `format.ts`          |
| `src/core/format.ts`        | `/k$/`                              | the number has one "k", at the end                                           |
| `src/core/format.ts`        | `/^\$\s/`                           | the amount has one "$", at the start                                         |
| `src/core/numbers.ts`       | `'ye\|añ'`                          | the last unit is what is left when no other one matches                      |
| `src/core/numbers.ts`       | `.replace('.', '')`                 | "ene." in one region is "ene" in another, and all of them are read           |
| `src/core/numbers.ts`       | `let loose = false`                 | it matters only after a thousand or a million, which sets it                 |
| `src/core/query.ts`         | `filters.categories?.include ?? []` | an unknown category makes no difference; the same for merchants              |
| `src/server/ai-cache.ts`    | `key('ask'`                         | one empty prefix still differs from the other; the same for `'explain'`      |
| `src/server/ai-registry.ts` | `''`                                | the fake ignores its key                                                     |
| `src/server/explain.ts`     | `end();`                            | it stops listening to a signal that nobody uses after the request            |
| `src/server/params.ts`      | `if (body === null) return ''`      | neither an empty text nor any other word is JSON                             |
| `src/server/rate-limit.ts`  | `'unknown'`                         | any one name does for visitors without an address                            |
| `src/server/rate-limit.ts`  | `.filter(Boolean)`                  | an address still gets one name of its own, though another one                |
