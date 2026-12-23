# ADR 0018: The eval cases are YAML files, read with the yaml package

- **Status:** Accepted
- **Date:** 2026-12-22
- **Plan:** follows 9.2 (the case format); adds a dependency (0.2, 11.5)

## Context

Plan 9.2 gives the eval cases as YAML: a question, the date, the query it should become, and a line
that says why. The maintainer reads them before writing `src/ai/` (plan 8.6), and docs/evals.md will
ask others to add more. Node has no YAML parser, and nothing in `package.json` had one directly.
`yaml` 2.9.1 was already in the lockfile, as a dependency of other development tools.

## Decision

- The 144 cases are in `evals/cases/<split>/`, one file per suite, language and dataset for `parse`
  and one per split for `explain`.
- `yaml`, version 2.9.1, reads them, as a development dependency. It has no dependencies of its own,
  and its licence is ISC. It reads YAML 1.2, where `2026-11-18` is a string and `no` isn't a boolean,
  so dates and Spanish need no quotes.
- `evals/cases.ts` checks every case against a Zod schema whose expected specs are the app's own
  `QuerySpecSchema`. An unknown field or an impossible date stops the run and names the file.
- Only the evals and their tests import it. The app doesn't, so it is in no bundle.
- A case keeps its `split` field, as in the plan, although its directory says it too. The loader
  refuses a case whose field and directory disagree, so moving one between splits takes two edits.

## Consequences

- A case reads as a question and its answer, with room for the `why`, and a diff of one is short.
- The editor doesn't type-check a case. `evals/cases.test.ts` does it on every push, and also checks
  what no type could: the counts of plan 9.1, that every expected query finds something in the data,
  and that leaving out a filter changes the result.
- Dependabot updates one more package.

## Alternatives considered

- **TypeScript objects:** checked by the compiler with no dependency, but they read as code, and the
  plan fixes YAML.
- **JSON:** no dependency either, but no comments, and every key and date in quotes.
- **js-yaml:** also in the lockfile, in two versions. Version 4 turns `2026-11-18` into a `Date`, and
  version 5 no longer does. `yaml` follows YAML 1.2 without having to know which one is installed.
