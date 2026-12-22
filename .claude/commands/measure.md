---
description: Vet a number (timing, size, score, eval result) before a pull request claims it
argument-hint: <the claim, as you would write it in the pull request>
---

Vet this claim before it goes in a pull request: $ARGUMENTS

Numbers here come from `pnpm bench:query` (300 ms at p95, plan 10.3), `pnpm bundle:check`
(175 KB), `pnpm lighthouse`, `pnpm mutation` and, from M4, `pnpm eval`. This server is shared,
and builds, test suites and Stryker load it, so a number taken at the wrong moment is noise.
Answer each question with evidence from a run, not from reading the code.

## Before you run

1. Write the claim in the words you would ship: "trend views are 30% faster at p95 on `co`".
   The questions test that sentence. Write down the result that would change your mind.
2. Read the measuring script: what it times, what it counts, what it leaves out.
3. Check the machine: `uptime` and `nproc`. If the one-minute load is above half the cores,
   find what is running (`top`) and wait for it, or stop it if you started it. `pnpm bench:query`
   prints the load before and after and warns when it was busy. If you can't get a quiet
   machine, alternate the two sides so both see the same noise, and say so.

## The questions

1. **What limits it?** Name the resource or code path that bounds the number (CPU in one
   process, the database, JSON, the network), from a profile you don't report:
   `node --cpu-prof`, `EXPLAIN (ANALYZE, BUFFERS)` for a query, `top` for the processes. If a
   change didn't move the number, the limit explains why.
2. **Was each side run as production runs it?** The production build (`pnpm build`, then
   `pnpm start`), not `pnpm dev`; the same data (`pnpm db:materialize` for the same day); the
   same warm-up; the same versions. Otherwise you compared set-ups, not code.
3. **Is it possible?** Do the arithmetic. Removing a step that takes 10% of a request can make it
   at most about 11% faster. A result past that measured something else: a cache, an error, a
   request that never ran.
4. **Did anything fail?** Count the errors and check the answers are right, not just present.
   Errors are often fast. `pnpm bench:query` stops at the first error status.
5. **Does it repeat?** At least 5 runs a side, alternating (A, B, A, B), so that warm-up and drift
   favour neither. Report the median and the range. A difference smaller than the spread between
   runs is no difference.
6. **Does it matter?** Next to a small result, give the whole path a visitor waits for, and the
   small result as a share of it.
7. **Did the work happen?** Check the timed part really did the work: the request reached the
   database, the body was read, the promise was awaited, the eval case ran instead of being
   skipped or cached.

For an eval result, also ask whether every case ran, whether the difference holds across runs
and models, and whether the cases that moved are the ones that matter.

## Report

- Lead with the verdict: faster, slower, no measurable difference, or inconclusive.
- Give the number with its unit, the number of runs, the range, the limit and the load: "trend
  p95 41 ms → 33 ms, median of 7 runs a side, range 32–35 ms, bound by JSON encoding, load 0.4
  on 16 cores."
- Say inconclusive when you can't name the limit, when one side wasn't run as production runs
  it, or when you couldn't check questions 4 and 7. Name the gap.
- One number in the pull request's description; the runs and the evidence in the PR's comments.

Adapted from the `benchmark-checklist` and `principle-explain-the-number` skills in pstack
(https://github.com/cursor/plugins/tree/main/pstack, MIT License, copyright 2026 Lauren Tan).
