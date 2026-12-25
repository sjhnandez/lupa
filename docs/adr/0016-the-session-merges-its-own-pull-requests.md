# ADR 0016: The session merges its own pull requests; only src/ai/ stays the maintainer's

- **Status:** Accepted
- **Date:** 2026-12-21
- **Plan:** departs from 0.1 (the maintainer's role), 0.2 rules 5 and 10, 0.3, 0.4, 11.6 steps 5
  and 6, the M2 exit criteria and the Spanish-wording risk in section 15; keeps 0.2 rules 1–3 and 11.7

## Context

The plan gave the maintainer two jobs besides writing `src/ai/`: "reviews and merges every pull
request" (0.1), with rule 5 saying "Never merge: the maintainer merges", and answering the sign-offs
in 0.4. By M3 every pull request already passed the full CI suite and a `/code-review` before the
maintainer looked at it, so their review sat after every automated gate. On 2026-12-21 the maintainer
asked for every limit that waits on them to go, except the authorship boundary: "Only src/ai is off
limits, the rest automatable."

## Decision

- The session squash-merges its own pull requests, Dependabot's and release-please's once every CI
  job is green and the `/code-review` findings that hold up are fixed. It never merges with
  `--admin` or past a failing or pending required check.
- Branch protection on main requires the branch to be up to date with main before it merges
  (`required_status_checks.strict`, turned on 2026-12-21). The maintainer's merge was where two pull
  requests that pass alone but break together got caught; now CI catches them, because each one
  runs again on top of the other.
- A PreToolUse hook on Bash (`.claude/hooks/guard-merge.py`, which reads commands with `shell.py`, tested in `test/guard-merge.test.ts`)
  blocks `gh pr merge --admin`, merging through the API, and any merge of a pull request whose
  files, as GitHub lists them, include a path under `src/ai/`. It fails closed when it can't ask
  GitHub.
- There are no sign-offs. Plan 0.4 now records only the M0 repository sign-off, given on
  2026-12-13.
- Gate decisions (loosening a tolerance or budget, retiring a test) are the session's, with the
  measurement or cause written in the pull request description. Never silently, as before.
- The Spanish is no longer a merge gate. The glossary and `pnpm i18n:check` cover it, and the
  maintainer reads it when they choose, after the merge.
- Unchanged: rule 1 and 11.7 (`src/ai/` is the maintainer's; pull requests that touch it are
  merged by the maintainer, and `/review-ai` never approves or requests changes), rules 2 and 3
  (no calls to a paid AI API, no secrets), and the steps in 0.3 that need the maintainer's accounts,
  secrets or hands, such as the Cloudflare Terraform apply in M6 and the screen-reader pass in M5.

## Consequences

- Green pull requests no longer wait. The cost is that no person reads a change before it lands,
  so CI and the review checklist are the whole defence. Treat a gate that is weakened in the same
  pull request it lets through as a finding, not a judgment call.
- The README and the About page said the maintainer reviewed every change; they now say so up to
  2026-12-21.
- Revisit if a merged change has to be reverted for a reason a person's review would have caught.
  Log it in docs/ai-log.md and consider bringing back review for that kind of change.

## Alternatives considered

- **Auto-merge in GitHub, with the session only enabling it.** This has the same outcome with one more
  setting to keep. It can be added later without changing this decision.
- **Keep the maintainer's review only for strings in Spanish.** That keeps a person in front
  of most UI pull requests, which is what the maintainer asked to drop; the glossary and the i18n
  check stay.
