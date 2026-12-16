# ADR 0014: No explain-back in pull requests

- **Status:** Accepted
- **Date:** 2026-12-13
- **Plan:** sections 0.3 (Every PR), 2 (Goals), 11.6 (Each pull request)

## Context

Plan 11.6 asked the maintainer to write an explain-back on every pull request: two or three lines, in
their own words, on what the change does and why, as evidence that each generated change was
understood. After M0, the maintainer decided it isn't needed.

## Decision

The explain-back is gone from the process, going forward and from the pull requests already
merged. The pull request template has no explain-back section; CLAUDE.md, CONTRIBUTING.md and
plan sections 0.3, 2 and 11.6 no longer ask for one.

Review stays: every pull request still gets `/code-review` with its findings posted and
answered, the maintainer's review (with a check of the Spanish), and the squash merge.

## Consequences

- One less step per pull request for the maintainer.
- The evidence that changes were reviewed is the review itself: `/code-review` findings and
  replies on each pull request, the AI log, and the merge.

## Alternatives considered

- **Keeping the section optional:** an empty template section on every pull request is noise.
