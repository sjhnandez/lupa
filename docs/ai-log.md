# AI log

Every substantive mistake the AI made while building Lupa: what was wrong, how it was caught,
the fix, and the lesson (plan 11.6). Newest first. Add entries with `/ai-log` in Claude Code.
Newer entries also say what now fails if the mistake comes back (**Enforced by**). `/correct`
reads the log for mistakes that happened twice and turns each into a check.

---

### 2026-12-23 · PR #167 · A test script that crashed the maintainer's machine

- **What was wrong:** to look for holes in the guard above, the session wrote a script that made up random shell commands
  and ran them in a scratch folder. Some defined functions that called themselves. When the script stopped a command after
  five seconds it stopped only the first shell, so the rest went on multiplying until the machine crashed. "Only `cd` and
  `touch`" had seemed safe enough to run without a limit.
- **How it was caught:** a guard test timed out, and a list of processes showed hundreds of leftovers. The machine went
  down before they could be stopped. No committed or uncommitted work was lost.
- **Fix:** the script is gone. The guard is tested on fixed commands that are read and never run.
- **Lesson:** what makes a command safe to run is not only which programs it names but how many it can start. Generated
  commands need a container with a limit on processes, and the maintainer's word first.
- **Enforced by:** a rule in CLAUDE.md. No check can recognise such a script.

### 2026-12-23 · Issue #61, partly from PR #60 · A guard that read shell without knowing shell

- **What was wrong:** the hook that keeps Claude Code out of `src/ai/` split commands with Python's `shlex`, which knows
  quotes and little else. #60's review had found four ways past it: a heredoc given to `bash` or `python3`, a glob such as
  `s*/ai`, a path relative to an earlier `cd`, and git commands that name no path, such as `git reset --hard`. Two more
  were in no list. A `#` comment hid every line after it, since newlines had been turned into `;` first, and that also
  worked on the hook that checks merges. And a command in `"$(…)"` was read as text. None of the
  past commands wrote a file there through one, but a `git reset --hard` in M1 would have discarded any work in it.
- **How it was caught:** `/code-review` on #60, and for the two others, reading the code for #61 and trying them.
- **Fix:** both hooks read a command as bash would (`.claude/hooks/shell.py`) and follow folders and variables through
  it. The first version had holes of its own: `/code-review` on #167 found 20, two of which the old hook had blocked.
  Four more reviews found 19, 17, 16 and 15 cases. The maintainer had #167 merged with the last 11 of those open: the
  old hook had them too, and they are in #169. On 6,990 commands from past sessions the new hook blocks 83 more, 64 of
  them Python heredocs that mention the folder, and 54 fewer, mostly `cd` before a command that only reads.
- **Lesson:** a check on a language needs a reader of that language. A list of known holes is a reason to look for
  others of the same kind, in the same place and in its siblings. And a stricter guard should be tried on
  past work first, or it gets in the way until someone turns it off. When every review finds as much as the one
  before, more of the same won't finish it: say so and ask, and look for a guard of another kind.
- **Enforced by:** "the gaps of issue 61" in `test/claude-hooks.test.ts`, which also lists what must stay allowed, and
  the merges that `test/guard-merge.test.ts` hides in comments, heredocs and scripts. A script in a file is still not seen: for
  that there is the `authorship` job.

### 2026-12-23 · Found in M6.1 · "Loading…" on film

- **What was wrong:** the first film for the README showed "Loading…" in place of a chart and of a list. The script waited
  for the network to be quiet, which says nothing about a part that hasn't asked for its code yet. The screenshots had
  the same mistake a day before, and the fix there didn't reach a script that takes its pictures by itself.
- **How it was caught:** looking at the frames before committing them.
- **Fix:** every frame of a new view waits until its sentence has changed and no "Loading…" is left.
- **Lesson:** a new way to take pictures of the app starts from the waiting that the old one learned.
- **Enforced by:** `everythingIsThere` in `scripts/readme-media.ts`, for these pictures. For the next script: nothing, a
  judgement call.

### 2026-12-23 · Found in M5.4 · A weekly job that had failed every week

- **What was wrong:** mutation testing was built in M0 and never gave a score. Its two Monday runs, on 2026-12-14 and
  2026-12-21, failed within a minute, and no session looked. On a clean checkout the type checker finds no
  `PageProps`, which `next typegen` writes, while a machine that has run the app has it already. With that fixed, the
  job hit its limit of 60 minutes. And once it finished, 174 mutants had no test that could reach them, because the
  tests for the SQL and the AI routes need a database and weren't part of the run.
- **How it was caught:** starting the job by hand for M5.4, the first task that needed its result.
- **Fix:** `pnpm mutation` writes the types first. The files run in six parts side by side, one of them with the
  integration tests. What it then found was mostly missing assertions, such as an explanation that says "fell forty
  percent" of a number below zero, plus some code that did nothing.
- **Lesson:** a check that isn't required has to be seen green once on GitHub before it counts as built, and looked at
  now and then after that. "It works here" says little about a clean checkout.
- **Enforced by:** `test/mutation.test.ts`: every file is in one part, and every part runs. That someone looks at the
  weekly run: nothing, a judgement call, which [the guide](mutation-testing.md) puts at the end of each milestone.

### 2026-12-23 · PR #158 · "Nothing a visitor writes gets through", with a way through

- **What was wrong:** to keep a visitor's words from the model, Explain refuses a query that matches nothing, since a
  sentence matches no transaction. The threat model then said that nothing they write can get there. But the text
  filter is folded before it is compared, and folding drops combining marks. "star" with small letters stacked on it,
  or with invisible variation selectors after it, matched like "star" and went to the model whole. The same change
  put Zod in the browser, 27 KB over the budget.
- **How it was caught:** `/code-review` on #158, which ran two such texts through the schema. Neither was tried before
  the document said "nothing". The bundle check in CI would have caught Zod.
- **Fix:** the model gets the folded text, the one that was compared. The first fix was a rule in the schema that
  refused such marks. A second review found that it also refused a question with "☕️" in it, as a failed answer that
  had been paid for, and that a page left open past midnight said "Something went wrong on our side" when its view had
  become empty.
- **Lesson:** when a check compares a simplified copy, ask what the simplifying threw away, since that part passes
  unchecked. Better still, pass on the simplified copy. A rule in a shared schema holds for everyone who uses it, so
  one that a single route needs belongs in that route. And the lesson of M5.2 again, one day later: before writing "nothing", try to get something through.
- **Enforced by:** "gives the model the text that was looked for" in `src/app/api/ai.int.test.ts`; `pnpm bundle:check` for
  Zod.

### 2026-12-23 · Found in M5.5 · Accessible by every check, and still silent or lost in places

- **What was wrong:** mostly things that appear or go away, which no check looked at. All were on pages that axe,
  Lighthouse and the keyboard tests had passed since M1:
  - Nothing said that a question was on its way, and an answer that read like the last one wasn't announced at all.
  - Buttons that go away when pressed ("Try again", the last filter's "Remove") took the focus with them. So did
    the bot check, whose box appeared without a word.
  - Behind the phone's sheet of filters, the announcements were out of reach.
  - The "not found" page had the explorer's title. Next.js uses the metadata of `not-found.tsx` only at the root, and the type
    checker and the build say nothing.
  - With the spacing that WCAG 1.4.12 lets readers set, a label in two charts was cut off.
  - After "Skip to main content", Back changed the address and not the view. A link to `#main` adds a step to the
    history that Next.js knows nothing of.
- **How it was caught:** the a11y-reviewer agent's audit found all but three. The label came from measuring every page
  at that spacing, and the bot check from walking the screen-reader script with Cloudflare's real widget: the tests'
  stand-in had no box to be in. `/code-review` on #157 found the skip link, and that two different questions with
  the same answer were still announced once.
- **Fix:** `fix:` commits in the pull request of M5.5, each with a test that failed before.
- **Lesson:** axe judges a page that holds still. For everything that changes, ask two things: what is said, also the
  second time, and where the focus is once the thing that had it is gone.
- **Enforced by:** `src/components/ask/ask.test.tsx`, `controls.test.tsx` and `explorer-view.test.tsx` for what is said
  and where the focus goes, "the focus" in `turnstile.test.tsx`, and titles and text spacing in
  `e2e/skeleton.spec.ts` and `e2e/shell.spec.ts`. A new part that appears or goes away is a judgement call: the
  a11y-reviewer, and [the screen-reader script](qa/screen-readers.md).

### 2026-12-22 · M5.2 · A policy for every page but some, and a threat model that promised more than the code

- **What was wrong:** the matcher of `src/proxy.ts` left out every path with a dot, as Next.js's guide has it, to
  skip files. `/en/x.y` isn't a file: it's a "not found" page in the full layout, and it had no Content Security
  Policy. The threat model said that every page had one. It also said that the model never sees a transaction,
  that using up a day's budget takes many addresses, that hooks keep Claude Code from `.env` files, and that a
  text with a wrong number is never seen. None of that was quite true.
- **How it was caught:** the security-reviewer agent, asked to hold every sentence of the document to the code. The
  end-to-end test tried a page that doesn't exist, but one without a dot.
- **Fix:** everything under a language is matched. The document says what is so, and what is accepted.
- **Lesson:** a pattern that excludes things needs a test for what it must not exclude. A security document is a
  list of claims, so check each one against the code, starting with "never", "only" and "every".
- **Enforced by:** "the paths it covers" in `src/proxy.test.ts` and `/no-such.page` in `e2e/security.spec.ts`. The
  sentences: nothing but the reviewer, a judgement call.

### 2026-12-22 · PR #153 (M5.1) · A usage page that counted failures as answers

- **What was wrong:** three things that `/stats` said or did, all of them wrong only on a bad day:
  - A question that failed, or that the budget refused, was drawn as "New answer from the AI", since its row has
    the source `live`. It also lowered the share "answered without asking the AI again".
  - The budget meter looked only at the month. With today's cap used up it still said that there was room, while
    every new question was refused. The architecture page said that the two always agree.
  - A count whose connection was lost never ended, and the next visitors waited for that same count for up to 5
    minutes.
- **How it was caught:** `/code-review` on #153. The tests had one failed question among 516, and a budget with
  no day in it.
- **Fix:** answers and questions without one are counted apart, the meter's state follows the guard's rule for both
  periods, and a count is given up after 5 seconds.
- **Lesson:** the same as for #146 and #148: for each thing a page claims, ask what it says when everything fails.
  When a page repeats a guard's decision, test it against the guard.
- **Enforced by:** "doesn't call it an answer when a question failed, was refused or was given up on" and the budget
  tests in `src/server/usage.int.test.ts`, which ask the guard too; "gives up on a load that never ends" in
  `src/server/keep-for.test.ts`; "draws no answers when every question failed" in
  `src/components/stats/stats-content.test.tsx`.

### 2026-12-22 · PR #138 (M3.4), found in M5.1 · Screenshot baselines of a page that was still loading

- **What was wrong:** 45 of the 71 baselines were taken before the page had finished. In 24, every comparison,
  day, month and list view on a phone among them, "Loading…" stood where the chart or the list belongs. The
  other 21 lacked "How this was answered". Playwright takes a baseline once two frames in a row are alike,
  which a page waiting for its code also gives. When it checks, it retries until a frame matches, so the
  loading page matched on every run, and a broken chart would have passed on a phone from #138 to now.
- **How it was caught:** regenerating the baselines for `/stats` rewrote 17 pictures that the change couldn't
  have touched, and they differed in height. No gate noticed, and neither did the review of #138, where the
  charts vanished from the pictures.
- **Fix:** every screenshot goes through `comparePage` (`e2e/visual/compare.ts`), which waits until nothing is
  loading and the late parts are there. All 45 were taken again from main's code, and a second run matched.
- **Lesson:** a baseline is a claim that the page looks right, so look at each new or changed one before
  committing it. Wait for what the page should show, not for it to hold still.
- **Enforced by:** "goes through comparePage, the only place that takes a picture" in
  `test/visual-tolerance.test.ts`, and `comparePage` itself, which fails while "Loading…" is on the page.

### 2026-12-22 · PR #150 (M4.5) · A concurrency group that could cancel the run it was meant to protect

- **What was wrong:** `evals.yml` put all the runs of a pull request in one concurrency group, so that two
  wouldn't spend at once. GitHub keeps one waiting run per group, and a newer one cancels it. Every label
  put on a pull request starts the workflow, even when its job is then skipped, so labels added together
  could have cancelled the evals without a word.
- **How it was caught:** `/code-review` on #150. The dry run on GitHub had passed, with one label.
- **Fix:** 4f3150c: no group. Runs share nothing, and each has its own cost cap.
- **Lesson:** a concurrency group is also a way to lose runs. Use one only where two runs would get in each
  other's way.
- **Enforced by:** "has no concurrency group, which would cancel waiting runs" in
  `test/evals-workflow.test.ts`.

### 2026-12-22 · PRs #146 and #148 (M4.2, M4.4) · Eval reports that said more than their run had shown

- **What was wrong:** the code was right for a full comparison that went well, and said the same of runs that
  had shown much less:
  - With an API key that doesn't work every model fails, all tie at zero, and the cheapest was "recommended".
    The command exited 0.
  - A run of one model recommended it, because it is always within 3 points of the best: itself.
  - Any real run took the place of `latest.json`, and with it of what the last full comparison recommends.
  - The `/evals` page showed speed and cost over all the questions beside a badge decided on the held-back
    ones, so a model could be recommended with a p95 over the limit written below it.
  - For a run stopped at its cost cap, the page said that each question was tried 3 times.
- **How it was caught:** `/code-review` on #146 (the first three) and on #148 (the last two). The report in
  the tests of #148 had the same speed on both splits, so no test could have seen the fourth.
- **Fix:** aaaadca and 2de991e. A recommendation needs two models that answered, a full comparison gives way
  only to another, the table goes by the questions that its rule goes by, and a run that stopped says so.
- **Lesson:** for every claim that a report makes, ask what a failed, partial or one-sided run would make it
  say. A fixture has to differ wherever the code could mix two things up.
- **Enforced by:** `evals/recommend.test.ts`; "fails when a model answered nothing, which says nothing of the
  model" and the `writeReport` tests in `scripts/eval-lib.test.ts`; "has every model with its numbers, and a
  badge on the recommended one" and "says what is missing from a run that is no full comparison" in
  `src/components/evals/evals-content.test.tsx`.

### 2026-12-22 · PR #145 (M4.1), partly found in M4.3 · Eval cases that a wrong answer would pass

- **What was wrong:** four of the 120 parse cases didn't test what their `why` says, because the data gives
  the wrong query the same answer:
  - `en-co-lookup-d1-and-ara` and `es-co-bares-fines-de-semana` passed with half of their list missing. Ara
    had no purchase that month, and both visits to bars were on a Saturday.
  - `es-co-compra-mas-grande` passed without "sin contar el arriendo" and without its period: the biggest
    purchase was the same either way, and it wasn't the rent.
  - `es-us-gastos-entre-200-y-500` wants the newest first, and found one transaction.

  #145 said that a test makes sure every filter matters. For the third case that was false: the test
  compared the engine's whole result, which counts everything that matched, while a grader sees only the
  one purchase listed. Nothing looked at sorts at all.

- **How it was caught:** the first two by `/code-review` on #145. The other two by the mutant fakes of M4.3
  that drop exclusions and flip sorts: they gave those answers and passed.
- **Fix:** 2071327 and d74a6c0. The four cases ask about other periods or amounts, and the checks on the
  cases use `sameResult`, the graders' own comparison.
- **Lesson:** a check that a test case is sharp has to compare what the grader compares, and only a wrong
  answer that fails shows that it is.
- **Enforced by:** "changes when a filter is missing" and "changes when any one value of a list is missing" in
  `evals/cases.test.ts`, and `evals/mutants.test.ts`, where every changed answer that still passes is listed
  by name or, for sorts, allowed by plan 9.3.

### 2026-12-22 · PR #143 (M3.5) · A stand-in for Cloudflare that took tokens Cloudflare refuses

- **What was wrong:** so that no test calls Cloudflare, `passesBotCheck` answered Cloudflare's test
  secrets locally, and the always-pass one (`1x…AA`) passed any non-empty token. That was read off
  the key table on Cloudflare's testing page. The same page says, under "Dummy token behavior", that
  test secrets accept only `XXXX.DUMMY.TOKEN.XXXX` and reject real tokens. So the stand-in passed
  tokens the real service refuses, and a test could pass here and fail against Cloudflare. It opened
  nothing new: outside production the test secret is the design (plan 11.2), and the dummy token it
  takes is public, so a preview with the AI on was already open to anyone who sends it. There, the
  budget and the per-IP limits are what bound the spending.
- **How it was caught:** `/code-review` (high) on #143. The second point was found by `/code-review`
  on #144, which first called the bug a hole.
- **Fix:** f13deb5: with `1x…AA`, only the dummy token passes. ADR 0008 says so.
- **Lesson:** before writing code that imitates a service, read the whole page on how it behaves, not
  just its table of keys. Then say what the bug changes for whom, and nothing more.
- **Enforced by:** "still wants a token, and only the dummy one, as Cloudflare does" in
  `src/server/turnstile.test.ts`.

### 2026-12-22 · PR #143 (M3.5) · End-to-end tests that passed only inside a time window

- **What was wrong:** three tests in `e2e/ask.spec.ts` depended on timing that wasn't theirs:
  - The Stop test had about 1 s (8 words at 150 ms) to press Stop. A late press let the
    explanation finish and be stored, so the retry got the stored text at once and failed too.
  - The limit test's eleven questions could straddle a UTC hour, which the limit counts by, and
    then never reach it.
  - Every test sent its first question as soon as the network went quiet. Until the page is
    hydrated, the ask form goes nowhere.
- **How it was caught:** the first two by `/code-review` on #143. The third was a WebKit failure in
  the full run that passed when re-run alone. Read as a cause and not as noise, it turned out to be
  the hydration wait.
- **Fix:** f13deb5 and 8681709. The fake writes at 500 ms a word in e2e, and the Stop test takes a
  view of its own for each attempt, so a missed Stop can't spoil the retry. The limit test waits
  for the next hour when it is less than 20 s away. `open()` waits for Explain, which is drawn only
  after hydration.
- **Lesson:** for every wait in a test, name the clock or the stored state it depends on, and make
  the test own it.
- **Enforced by:** nothing: a judgement call. `--repeat-each 3` in all five browsers (225 of 225)
  showed the fixes hold, but nothing would catch a new test with a window of its own.

### 2026-12-17 · PR #113 · A way to reproduce a bug that could have called the real AI

- **What was wrong:** `/blast-radius` told the agent to reproduce a risk in the running app with
  `pnpm build && pnpm start`. Without `AI_IMPL=fake`, `registeredAi` loads the maintainer's
  module whenever a key is set (and `next start` loads `.env*` files), so following the command
  could have called the Claude API (rule 2).
- **How it was caught:** `/code-review`, which followed the command to `src/server/ai-registry.ts`.
- **Fix:** reproducing always runs on the fake: the end-to-end suite, or `AI_IMPL=fake` with
  `scripts/with-test-db.ts`. The command says what happens without it.
- **Lesson:** an instruction that starts the app names the mode it runs in; the default is the
  real module.
- **Enforced by:** nothing: a judgement call, under CLAUDE.md rule 2. Every command in
  `.claude/commands/` that starts the app could be checked for `AI_IMPL=fake`: a candidate for
  `/correct`.

### 2026-12-17 · PR #113 · A claim that the tests run the maintainer's module

- **What was wrong:** `/blast-radius` and `/review-ai` said that `pnpm test` and
  `pnpm test:contract` run the AI module, so a review could take a fact about it as far as "ran
  it". In fake mode the contract runs on the fake, and the module holds only `index.ts`: neither
  suite runs a line of it.
- **How it was caught:** `/code-review`, which read `scripts/test-contract.ts` and listed the
  module.
- **Fix:** both commands say the module's code runs only in tests the maintainer writes for it,
  and that without one a fact about it stops at reasoning.
- **Lesson:** before writing what a suite covers, read what it includes.
- **Enforced by:** nothing: a judgement call.

### 2026-12-17 · PR #118 · A date range that started at the current time of day

- **What was wrong:** `pnpm retro --since 2026-12-16` passed the date to git as it was, and git
  reads a bare date as that day at the current time. A run in the evening left out the morning
  of the milestone's first day, the exact use `/ai-log` now suggests.
- **How it was caught:** `/code-review`, which ran `git log` with both forms on this repository.
- **Fix:** a date starts at `00:00:00`; the range is built in `retro-lib.ts`.
- **Lesson:** run a date-handling tool against real data at an awkward hour before trusting its
  edges.
- **Enforced by:** `logRange` in `scripts/retro-lib.test.ts`.

### 2026-12-17 · PR #112 · Mutants that survive because Stryker doesn't run the tests

- **What was wrong:** the test reviewer's sweep counted surviving mutants in any file as a lead.
  Stryker runs only the Node unit tests (`vitest.stryker.config.ts`), so a file covered by
  component, integration or end-to-end tests, such as `src/core/compile.ts` with its
  `compile.int.test.ts`, shows survivors those tests catch. The sweep could have called the only
  tests of that code low value.
- **How it was caught:** `/code-review`, which read the Stryker config.
- **Fix:** the lead is used only in `src/core/` and `src/server/`, after checking the other
  suites for each survivor.
- **Lesson:** before using a tool's output as evidence, check what it ran.
- **Enforced by:** nothing: a judgement call.

### 2026-12-17 · PR #109 · A review rule that the plan's own guard order breaks

- **What was wrong:** the new review checklist called any cache hit that skips Turnstile, the
  limits or the budget a trust-boundary bug. Plan 7.8 puts recorded examples and the cache before
  them on purpose, so every review following the checklist would have flagged the designed
  pipeline in `ask.ts` and `explain.ts`.
- **How it was caught:** `/code-review`, which read plan 7.8.
- **Fix:** a skip is a finding only when plan 7.8 doesn't allow it.
- **Lesson:** three of these five came from text adapted from gstack and pstack and not checked
  against this repository (this one, the Stryker lead in #112, and what the suites run in #113),
  and a fourth, `pnpm retro`'s 48-hour follow-ups, was caught by running it before review. A rule
  taken from another project is checked against the plan and the config it will meet before it
  ships.
- **Enforced by:** nothing: a judgement call. A class for `/correct`, which may find a check for
  part of it.

### 2026-12-17 · M3.3 · A time limit that started again with every word

- **What was wrong:** `/api/explain` gave the AI module two seconds to stop once its signal fired, but counted
  them anew for each event. A module that ignored the signal and kept sending words was never stopped, and
  the call went on costing money after the visitor had left. The ADR in the same change said that the route
  stops waiting after two seconds.
- **How it was caught:** `/code-review`. The tests only had modules that stop when told, or say nothing.
- **Fix:** the two seconds are counted once for the whole stream. The new test has a module that never stops;
  on the old code it ran for 8 seconds, until the module gave up.
- **Lesson:** a limit on a stream belongs to the stream, not to each read. Test a limit with something that
  ignores it.

### 2026-12-17 · M3.3 · One way to fill the table closed, another left open

- **What was wrong:** refused requests were kept out of `ai_requests`, because anyone could send millions and
  fill the table. Recorded and cached answers, which need no bot check and have no limit, still added a row
  each time.
- **How it was caught:** `/code-review`, which applied the ADR's own reason to the other paths.
- **Fix:** those answers get a row up to 60 times an hour for one visitor and 5,000 times a day for everyone.
- **Lesson:** after closing a hole, list every other path to the same place.

### 2026-12-17 · M3.2 · A command whose real mode could never work

- **What was wrong:** `pnpm examples:record --real` loaded the AI module with `import()` after Vite's runner
  had closed, so it would have stopped before the first question. The dry run on the fake worked, and it was
  the only mode anyone had tried: the real one is the maintainer's to run.
- **How it was caught:** `/code-review`, which copied the pattern into two small files and ran them.
- **Fix:** the module is imported at the top. What only the real mode does (choosing the module, writing the
  file) is now in functions with tests, and one test loads the script through Vite as the command does.
- **Lesson:** a dry run proves only the steps it shares with the real one. Test the others apart,
  above all when someone else will be the first to run them.

### 2026-12-17 · M3.2, part of it from M3.1 · "How much on 🍕?" got the answer about ☕

- **What was wrong:** the cache key dropped everything at the ends of a question that wasn't a letter, a
  digit or a short list of signs. An emoji went too, so two questions that differ only in one shared an
  answer for a day. The list of signs had already been extended once, for "50€" and "Disney+".
- **How it was caught:** `/code-review`.
- **Fix:** only punctuation and spaces are dropped, so whatever nobody thought of stays.
- **Lesson:** when a key leaves things out, list what is safe to leave out, not what to keep.

### 2026-12-17 · M3.2 · Money counted twice if the cron ran twice

- **What was wrong:** closing a past day of the AI budget read what was still reserved, and moved it in a
  later transaction. Two runs at once would both have moved it. Reserving and settling were tested with 20
  requests at once, but this wasn't.
- **How it was caught:** `/code-review`.
- **Fix:** the amount is read again under the lock. The first test ran the cron 20 times at once and passed on
  the old code too, because the runs never overlapped. The one that stayed holds the row until two runs wait
  for it, and fails on the old code.
- **Lesson:** "many at once" is no test if they finish one after another. Make them meet, and run the test
  on the code it is meant to catch before believing it.

### 2026-12-16 · M0, found in M2.5 · Screenshots that let a line of text change

- **What was wrong:** a picture could differ in 0.1% of its pixels and still pass. That sounds strict, but a
  short text on a full page is less. "0% más" became "$ 300 más" in the Spanish list, and the test passed.
- **How it was caught:** recording all the pictures again changed two that nobody had touched.
- **Fix:** no pixel may differ. The first attempt still allowed each pixel's colour to shift, which
  `/code-review` caught.
- **Lesson:** try a gate on a change it must stop. A tolerance chosen by feel is a guess.
- **Enforced by:** `test/visual-tolerance.test.ts`, which reads the visual config: `maxDiffPixels`
  and `threshold` are set to 0, since Playwright's default threshold is 0.2; no project loosens them or
  skips its screenshots; and the config never skips or rewrites the baselines. It parses every
  Playwright file, and a screenshot whose options allow a difference, or can't be read where they are
  written, fails. It fails on both configs that let a change through.

### 2026-12-16 · M2.3, found in M2.7 · The same bug, fixed in one place only

- **What was wrong:** with the focus on a view tab, Alt and the left arrow moved to the next tab instead of
  going back. The code review of M2.4 had found exactly this in the charts. It was fixed there, and nobody
  looked for the other places that handle arrow keys.
- **How it was caught:** by reading the tabs' code to write a keyboard journey.
- **Fix:** one shared check for the charts, the tabs and the lists of options, which had it too, with
  tests. Its code review then found Ctrl and Space still choosing a period, and Shift and Enter no longer
  choosing an option (#92).
- **Lesson:** a finding is about a pattern, not a line. Search for its siblings before closing it.
- **Enforced by:** `keyAction` (`src/components/keys.ts`), the one way to read the keys that move, which
  leaves them to the browser with a modifier; lint `lupa/plain-keys` fails on comparing `event.key` with
  them, or looking anything up by it, anywhere else in the pages and components.

### 2026-12-16 · M2.3, found in M2.5 · Every tab looked open in a contrast theme

- **What was wrong:** the open view has a line under its tab, and the others have a transparent one. Forced
  colours, such as Windows contrast themes, draw transparent borders too, so all five tabs had the line.
- **How it was caught:** looking at screenshots with forced colours on, taken for the charts. axe can't see
  it: the state was still right for screen readers.
- **Fix:** the closed tabs' line takes the colour of the background, and a test compares the five.
- **Lesson:** a transparent border is not "no border". Look at every state in forced colours, not only the
  part being built.

### 2026-12-16 · M2.4 · Turning a page lost the keyboard's place

- **What was wrong:** "Next" moved the focus to the top of the list, and then the new page replaced the
  list, focus and all. The next Tab started from the top of the document. The test only checked the focus
  right after the click, with an answer that never changed.
- **How it was caught:** `/code-review`, with eight more findings. Two others were sentences that the data
  doesn't support: "Nothing changed" where one side had no data, and "comes first" of a group that was last
  on screen.
- **Fix:** the list stays in place and only its rows change. The captions say what the order and the data
  allow. A property test now draws any valid query.
- **Lesson:** check the focus after the answer arrives, not after the click. And a sentence that code writes
  about data needs a test for each case where it would be false.

### 2026-12-16 · M2.4 · Charts that only worked with a mouse

- **What was wrong:** the trend showed its tooltip when the pointer moved. A tap presses without moving,
  so on a phone nothing happened. The component tests passed, because they sent the same made-up
  "pointer moved" events that the code listened for.
- **How it was caught:** an end-to-end test that taps, on the emulated phones.
- **Fix:** the chart also reacts to the press, and a tap elsewhere closes the tooltip.
- **Lesson:** test what a person does, such as a tap, and not the event the code expects. For anything
  under a pointer, that needs a real browser and a touch screen.

### 2026-12-16 · M2.1, found in M2.4 · Footer links too close together on a narrow phone

- **What was wrong:** in Spanish, at 320 pixels, the footer's links wrap to two lines 20 pixels apart.
  WCAG 2.2 asks for 24. The accessibility checks ran on every page, but only at each browser's usual size,
  and the test at 320 pixels only looked for sideways scrolling.
- **How it was caught:** the first test to run axe at 320 pixels, written for the charts.
- **Fix:** the links are 28 pixels tall.
- **Lesson:** a layout that changes with the width needs its checks at the narrow width too, in the longer
  language.

### 2026-12-16 · M2.3 · Clearing the filters broke the comparison

- **What was wrong:** "Clear filters" removed the period in every view. A comparison needs one, so it
  went on to compare a year and a half with one month, and its "Compare with" menu no longer did
  anything. "All dates" did the same.
- **How it was caught:** `/code-review`. A property test already checked that every change gives a valid
  spec, and this one is valid. It just means nothing.
- **Fix:** without a period, a comparison goes back to this month, and it no longer offers all dates.
- **Lesson:** valid isn't the same as sensible. For each control, ask what it does in every view, not
  only in the one it was built for.

### 2026-12-16 · M2.2, found in M2.3 · A library that held back the URL

- **What was wrong:** nuqs was added because the plan names it, with its size measured but not its
  behaviour. It delays writes to the URL, up to 320 ms in Safari, so a link followed at once lost the
  last change.
- **How it was caught:** an end-to-end test failed now and then in WebKit. It had passed in CI before
  the merge. Run 30 times in Playwright's image, it failed 5.
- **Fix:** a 40-line hook on Next.js's own history support, which also frees 5.9 KB.
- **Lesson:** a test that fails now and then is a finding. Repeat it until it shows the cause, before
  blaming the runner or making it wait.

### 2026-12-16 · M1.9 · A test of the rules that compared the document with itself

- **What was wrong:** the test for the interpretation rules checks that each period covers the dates
  beside it. For "in August" the period is already two dates, so any August passed, even the wrong
  year's. The tables could also lose all their checks if a header was renamed. And one rule was
  wrong: amounts "in whole dollars", so "over $12.50" would have lost its cents.
- **How it was caught:** `/code-review`. I had broken the document in 13 ways to see the test fail,
  but not in that one.
- **Fix:** those rows are compared with `monthPeriod`, which implements the rule, and the tables must
  have their rows.
- **Lesson:** a check needs a second source. When both sides come from the same line, it can only
  agree.

### 2026-12-16 · M1.6, found after M1.8 · The random questions had twice the filters they asked for

- **What was wrong:** the property test that compares SQL with the reference engine asks for each
  filter 15% of the time. It got each one about 31% of the time: I assumed fast-check includes an
  optional field half the time, and it does so five times in six. It also prefers extreme values,
  which skewed the dice. So four in ten questions matched nothing, where the test allows half.
- **How it was caught:** CI failed on main by chance, with 204 empty results of 400. Every answer
  still agreed.
- **Fix:** the odds no longer depend on fast-check's defaults, and a test counts how often each
  filter appears. At 25%, a third of the questions are empty, far from the limit.
- **Lesson:** when a test draws random cases, test the draw. A wrong rate doesn't fail; it makes
  the property prove less, until a limit happens to trip.

### 2026-12-16 · M1.8 · The fallback for missing days gave wrong totals a place to stay

- **What was wrong:** when adding the missing days failed, `/api/query` answered from the days it
  had. But it sent that answer like any other, so the CDN could serve a total without the latest
  days to everyone for a minute. The fallback also covered only an error: while another process
  held the lock for a rebuild, the query waited without limit, and Vercel would have cut it off
  after 15 seconds. With the database unreachable, two waits of 10 seconds did the same.
- **How it was caught:** `/code-review`. The tests made the step fail at once, with a plain error.
- **Fix:** the answer says it may be incomplete and isn't cached, and every wait has a limit that
  fits in the route's. Integration tests now hold the real lock.
- **Lesson:** a fallback has three questions, not one: what if the step fails, what if it never
  ends, and who keeps the second-best answer.

### 2026-12-16 · M1.3, found in M1.8 · The logs left out why a query failed

- **What was wrong:** the daily cron logged `error.message`. For a query sent through Drizzle that
  is the whole statement with every parameter, thousands of them for an insert, and not the
  reason, which is in `cause`. M1.8 repeated the pattern in two more places.
- **How it was caught:** `/code-review`, by reading Drizzle's error class. The tests rejected with a
  plain `Error('us broke')`, which the driver never throws.
- **Fix:** `reasonFor` (now `src/db/reason.ts`), tested with Drizzle's own error class.
- **Lesson:** build the errors in a test the way the library does, or the test checks an error that
  can't happen.
- **Enforced by:** lint `lupa/log-reasons` (`lint/log-reasons.mjs`, tested in
  `test/log-reasons.test.ts`), which names `reasonFor`. It goes by type, not by name: outside
  `reasonFor` and tests, it fails on reading `message` or `stack` off any Error, on an Error in a
  template or `String()`, and on handing `console` an Error or a value of unknown type. `reasonFor`
  moved to `src/db`, so the pool's own logs, the last two that printed `error.message`, use it too.

### 2026-12-16 · M1.7 · Right numbers under wrong names

- **What was wrong:** every number in the facts was correct, but several were described as something
  else. An overall average was called "Total". A comparison had two different "previous periods". A
  period from before the data counted as $0, so spending "rose" by its full amount. A note said the
  same days were compared when they weren't.
- **How it was caught:** `/code-review`. The tests checked that the facts' numbers matched the
  results, and never read the labels as the model would.
- **Fix:** labels follow the metric, ambiguous facts are left out, and a side with no data has no
  value. Each case has a test on the label or the note itself.
- **Lesson:** when text goes to a model, its wording is part of the output. Read whole examples of
  it, above all for empty, partial and unusual questions.

### 2026-12-16 · M1.7 · The number check let wrong numbers through

- **What was wrong:** names from the answer are skipped before the numbers are read. A monthly trend
  has buckets named "December", so in "it ended on December 25" the month was skipped and the 25
  left over passed as a count of 25 transactions. The English check also read Spanish months, so
  the "ago" in "21 months ago" was August. "Twenty-one" was read as 20, "ten and fifteen" as 25,
  "7 months" passed as 7 days, and "a fifth" wasn't seen at all.
- **How it was caught:** the dates by widening the property test from the facts' numbers to their
  notes and the question; the rest by `/code-review`. The property test only writes numbers the way
  the facts do.
- **Fix:** part of a date is never skipped when a day stands next to it, each language reads its own
  months, number words follow the language's grammar, and lengths keep their unit.
- **Lesson:** a generated test covers the forms its generator knows. Text from a model needs
  hand-written cases too: words, fractions, other units, other ways to write a date.

### 2026-12-16 · M1.7 · "Highest" skipped the month in progress

- **What was wrong:** the facts took both extremes of a trend from whole buckets only, so when
  December so far was already above every other month, Explain would have been told that the highest
  was another one.
- **How it was caught:** rereading the code before the first commit.
- **Fix:** a partial bucket can be the highest, never the lowest, and a note names the partial ones.
- **Lesson:** a rule that is right for a minimum isn't automatically right for a maximum.

### 2026-12-16 · M1.6 · Two implementations agreed on three wrong answers

- **What was wrong:** comparisons crashed on dates like 0050-01-01 (JavaScript reads those years as
  1950, since M1.5's alignment), filtering by a merchant that only has transfers always showed
  nothing, and a text filter made only of accents matched every transaction.
- **How it was caught:** `/code-review`. The 800-spec property test passed, because all three
  faults were in definitions the compiler and the reference engine share, and the random specs
  never produced such inputs.
- **Fix:** the schema bounds dates to 1900–2199 and refuses text that folds to nothing; naming a
  transfer merchant asks for transfers. Each has its own test.
- **Lesson:** comparing two implementations says nothing about what they share. Keep that part
  small and test it directly, with odd inputs.

### 2026-12-16 · M1.6 · A dropped connection in use would have crashed the function

- **What was wrong:** M1.1 gave the pool an error listener and called lost connections handled.
  node-postgres only listens on idle connections: one in use emits `error` itself, so a
  connection that Neon dropped during a query, the cron or a migration would have been an uncaught
  exception instead of one failed query.
- **How it was caught:** an integration test for the query runner killed its connection mid-query;
  the assertions passed, but Vitest reported an unhandled error.
- **Fix:** `createPool` also listens on every connection it opens, so all callers are covered.
- **Lesson:** test a failure by causing it. The M1.1 fix was written from the library's
  documentation and never saw a connection die.

### 2026-12-14 · M1.5 · Compare alignment counted a day with no data

- **What was wrong:** `alignComparison` clipped the comparison to the days elapsed in the main
  period counting today, but data runs through yesterday, so "this month vs last month" on the
  14th compared 13 days of data with 14, and on the 1st showed a -100% change. It also aligned only
  relative "to date" periods, in one direction, and by day count, so "December vs November",
  "last month vs this month" and year-over-year comparisons across a leap year were off.
- **How it was caught:** `/code-review` on the branch, before the pull request.
- **Fix:** alignment now works on days with data: the period that contains today is cut back to
  yesterday and the other is shortened to the same stretch, on the calendar when both start on a
  1st; either side may be the one in progress, and on a first day both are empty.
- **Lesson:** when a rule talks about "elapsed days", check what the data actually holds on the
  boundary days (today, the 1st) before counting.

### 2026-12-14 · M1.3 · Materialization could move the window back or roll a version back

- **What was wrong:** the first `ensureDays` computed its window before taking the advisory
  lock and deleted every stored day after its own `to`, so a caller that waited (a build behind
  another build's migrations, say) could delete the day a newer caller had just added. It also
  rebuilt on any version mismatch, so an old deployment's cron could rebuild the window back to
  its own generator version after a new build had moved it forward.
- **How it was caught:** `/code-review` on the branch, before the pull request.
- **Fix:** the clock is read after the lock; a caller whose window is behind the stored one, or
  whose generator version is older than a stored day's, writes nothing; only older versions
  trigger a rebuild. Integration tests cover both.
- **Lesson:** with a lock, compute what you will act on after acquiring it, and make every
  "rebuild" or "delete" condition one-directional when two versions of the code can run at once.

### 2026-12-13 · M1.1 · The src/ai/ guard blocked commands it couldn't parse, even without src

- **What was wrong:** when shlex couldn't split a command (valid bash such as `$'it\'s'`
  quoting), the guard's catch-all treated it as an error and blocked it, even when it never
  mentioned `src`. Failing closed was right for commands that might name `src/ai`, but it also
  blocked unrelated work.
- **How it was caught:** the guard blocked ordinary commands during M0 and M1.1.
- **Fix:** on a parse failure, the guard blocks the command if it can spell `src` (any case,
  after removing quotes, backslashes and line continuations as bash would) and lets it run
  otherwise, with tests for both. The first version searched the raw text and claimed to be no
  looser than the parsed path; `/code-review` on #60 showed `s''rc/ai` getting through, which
  the parsed path and the old catch-all both blocked. The same draft committed a stray `.pyc`.
- **Lesson:** a fail-closed default needs a scope, but narrowing it is a security change: test
  the narrowed path against the spellings the strict path already catches before claiming
  parity.

### 2026-12-13 · M1.1 · Assumed every preview build gets its own database

- **What was wrong:** `vercel-build` ran migrations and the seed on every deployment, and ADR 0004
  said "each preview migrates its own Neon branch". Nothing checked that. The project's Preview
  variables point at main; Neon creates a branch per deployment and deletes it only with the
  deployment's last copy, and branch creation fails at the Free plan's 10. What a deployment gets
  then isn't documented, so an unmerged pull request's migrations could have run on production.
  The same draft also left `pg` in devDependencies though the app will import it at runtime, and
  ran migrations without a lock.
- **How it was caught:** `/code-review` on the branch, then reading `vercel env ls` (names only)
  and Neon's integration docs.
- **Fix:** production builds record their database host in `deploy_target`; a build that isn't
  production stops before migrating if that host is its own (`src/db/deploy.ts`, with
  integration tests for both cases). Migrations and the seed take an advisory lock; `pg` moves
  to dependencies.
- **Lesson:** a build step that writes to a shared resource needs a check that it has the
  resource it thinks it has; "the platform isolates previews" is a claim to verify, and to
  guard where the failure mode is undocumented.

### 2026-12-13 · After the M0 merge · The Stop hook's tree hash could miss a quick edit

- **What was wrong:** `workingTreeHash` copied git's index to a throwaway file so git could skip
  unchanged files, but the copy got a fresh timestamp. Git re-reads files edited in the same
  second the index was written ("racily clean") by comparing against the index's timestamp, so
  with the newer copy a same-size edit made that quickly looked unchanged. The Stop hook could
  then miss unchecked changes, or record a check against the wrong content.
- **How it was caught:** CI on #56: the test "is the same before and after committing the same
  content" failed once, though it had passed locally and on earlier runs.
- **Fix:** the copy keeps the real index's timestamps; a deterministic test (ctime ignored, file,
  entry and index stamped with the same second) fails without the fix.
- **Lesson:** a test that fails once in CI is a bug report until proven otherwise; find the
  timing it depends on and pin it in a test instead of re-running.

### 2026-12-13 · After the M0 merge · ADR 0012's CI dispatch didn't satisfy required checks

- **What was wrong:** ADR 0012 claimed that dispatching `ci.yml` on release-please's branch would
  satisfy the release pull request's required checks, because the check runs land on its head
  commit. That was asserted, not verified: GitHub refused to merge #48 with "13 of 13 required
  status checks are expected", although every dispatched check had passed.
- **How it was caught:** the first release pull request (#48), when it was merged.
- **Fix:** ADR 0015: release-please uses a fine-grained token, so its pull requests run CI through
  the normal `pull_request` event; the dispatch step is removed.
- **Lesson:** a workaround for a platform rule is a hypothesis until it has passed the real gate
  once; say so in the ADR, and test it on a throwaway pull request before relying on it.

### 2026-12-13 · After the M0 merge · The visual baselines contained the app version

- **What was wrong:** the footer shows "Version 0.1.0", and the screenshot baselines captured it,
  so release-please's first pull request (0.2.0) failed the required visual gate. Every release
  would have been blocked.
- **How it was caught:** CI dispatched on release pull request #48 (ADR 0012) failed `visual`.
- **Fix:** the first attempt masked the version, and a simulated 0.2.0 build still failed: a mask
  hides the text but not its width, and the wider version moved the link beside it. The
  screenshots now replace the version with 0.0.0 before comparing; simulated 0.2.0 and 0.10.0
  builds pass. Its real text stays covered by the e2e and Storybook tests.
- **Lesson:** before taking a baseline, list what changes on its own (versions, dates, build ids)
  and normalize it, then prove the fix by simulating the change rather than trusting the mask.

### 2026-12-13 · PR #47 · The Stop hook watched only one worktree

- **What was wrong:** the first version of the Stop hook (ADR 0013) hashed only the session's
  current worktree and kept one turn-start record per checkout. Edits in another worktree, where
  CLAUDE.md says task work happens, went unnoticed; two sessions overwrote each other's start;
  and if recording a turn's start failed, the stale record from the previous turn stayed in use.
- **How it was caught:** `/code-review` on PR #47.
- **Fix:** every worktree is hashed, state lives in the shared git directory, the turn start is
  kept per session and deleted before it is rewritten; tests cover each case.
- **Lesson:** a check that watches "the work" must be designed against how the work is actually
  done here (worktrees, parallel sessions), not against the simplest checkout.

### 2026-12-13 · M0 (PR #1) · The src/ai/ guard was a denylist, and it leaked

- **What was wrong:** the PreToolUse hook blocked shell commands by matching known write
  patterns. `cd src/ai && echo x > index.ts`, `git -C . checkout main -- src/ai/index.ts`,
  `python3 -c "open('src/ai/x','w')"`, `curl -o`, `tar -C` and the path `src//ai/x.ts` all got
  through, while its comment claimed it failed closed.
- **How it was caught:** `/code-review` on PR #1, which ran each bypass against the hook.
- **Fix:** the guard parses commands with Python's `shlex` and fails closed: when a command names
  `src/ai` (after normalizing the path), a glob that reaches it or the `src` directory, every part
  must be a read-only program, git may not rewrite files, and output may only go to `/dev/null`
  or `/tmp`. Sixty must-block and must-allow cases in `test/claude-hooks.test.ts`.
- **Lesson:** a guard enumerates what is allowed, not what is forbidden; a denylist only lists
  the attacks its author thought of.

### 2026-12-13 · M0 (PR #1) · The i18n check mixed up two translators named t

- **What was wrong:** each translator binding's calls were collected from the whole file, so two
  components in one file that both name their translator `t` counted every key under both
  namespaces, producing false "undefined" errors and hiding unused keys.
- **How it was caught:** `/code-review` on PR #1, reproduced with a two-component file.
- **Fix:** a binding owns the text from its declaration to the next declaration of the same name;
  regression test added.
- **Lesson:** a regex scan of code needs at least a rough notion of scope; test it on the
  common file shapes, not just one component.

### 2026-12-13 · M0 (PR #1) · The theme toggle stuck when storage was blocked

- **What was wrong:** `currentTheme()` read the choice from localStorage, so when storage threw
  (Safari with storage blocked) the page switched theme but the toggle's state never changed, and
  the visitor couldn't switch back.
- **How it was caught:** `/code-review` on PR #1; the new test fails on the old code.
- **Fix:** `<html data-theme>` is the source of truth; storage only persists it.
- **Lesson:** when state is mirrored in two places, read it from the one that can't fail.

### 2026-12-13 · M0 · The bundle budget counted scripts browsers never download

- **What was wrong:** `scripts/bundle-budget.ts` added up every `<script src>` in the page,
  including Next.js's legacy polyfills, which are marked `nomodule` and skipped by every browser
  that supports ES modules. The skeleton measured 192.2 KB against the 170 KB budget.
- **How it was caught:** the budget failed on an almost empty page, and splitting the total by
  chunk showed a 39.5 KB core-js bundle with `noModule` on its tag.
- **Fix:** `nomodule` scripts are excluded, with a test; the skeleton measures 153.5 KB.
- **Lesson:** when a gate fails surprisingly, check the measurement before the thing measured.

### 2026-12-13 · M0 · A mobile header fix that broke the focus order

- **What was wrong:** to make the mobile header shorter, the build session moved the language
  and theme controls up to the logo's row with CSS `order`, while the DOM kept them after the
  navigation. Keyboard focus would have jumped from the navigation back up to the top row.
- **How it was caught:** the session's own review against WCAG 2.4.3 before committing; no test
  covers visual order yet.
- **Fix:** reverted; the mobile header stays three rows until M2 redesigns it.
- **Lesson:** never reorder interactive elements visually with CSS `order`; change the DOM order
  or the layout.

### 2026-12-13 · M0 · Deprecated next-intl APIs written from memory

- **What was wrong:** the locale setup used next-intl's `requestLocale` and `setRequestLocale`,
  the pattern from earlier versions. next-intl 4.17 deprecates both in favour of Next.js's
  `next/root-params`.
- **How it was caught:** typescript-eslint's `no-deprecated` rule failed the lint gate.
- **Fix:** `src/i18n/request.ts` and `src/i18n/locale.ts` read the `[locale]` root parameter
  instead (ADR 0007).
- **Lesson:** for libraries that move fast, read the installed version's types and docs
  (`node_modules`) before writing; training memory lags.

### 2026-12-13 · M0 · The src/ai/ guard missed `perl -pi`

- **What was wrong:** the hook that blocks shell writes under `src/ai/` required a space before
  the `-i` option cluster that its own pattern had already consumed, so `perl -pi -e … src/ai/…`
  was allowed.
- **How it was caught:** the guard's unit tests (`test/claude-hooks.test.ts`) failed on that case.
- **Fix:** the pattern now matches any option cluster containing `i`, and `--in-place`.
- **Lesson:** security-relevant regexes need a table of must-block and must-allow cases before
  they ship.

### 2026-12-13 · M0 · The i18n check's annotation pattern ran across lines

- **What was wrong:** the pattern for `// i18n-keys: …` comments accepted newlines, so it
  swallowed the next line of code and reported `const t` as a message key.
- **How it was caught:** running `pnpm i18n:check` on the real code base produced the impossible
  key.
- **Fix:** the pattern stops at the end of its line, with a regression test.
- **Lesson:** `\s` in a regex includes newlines; use `[ \t]` when a match must stay on one line.
