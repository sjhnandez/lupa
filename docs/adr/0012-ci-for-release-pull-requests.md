# ADR 0012: CI for release-please's pull requests runs by dispatch

- **Status:** Superseded by ADR 0015 (dispatched runs turned out not to count toward required checks)
- **Date:** 2026-12-13
- **Plan:** sections 11.3 (every CI job required for merging), 11.4 (release-please, branch protection)

## Context

release-please opens and updates its release pull request with the workflow's `GITHUB_TOKEN`.
GitHub doesn't start workflows for events created with that token (except `workflow_dispatch`
and `repository_dispatch`), so `ci.yml` never runs on the release pull request. With every CI job
required by branch protection, and administrators included, the release pull request could
never be merged.

## Decision

`ci.yml` also runs on `workflow_dispatch`. After release-please creates or updates its pull
request, `release.yml` dispatches `ci.yml` on the pull request's branch
(`gh workflow run ci.yml --ref <branch>`). The dispatched run reports its check runs on the
branch's head commit, which is the commit the required checks are evaluated on. The release job
gets `actions: write` for the dispatch; nothing else changes.

The repository setting "Allow GitHub Actions to create and approve pull requests" is on, so
release-please can open its pull request at all.

## Consequences

- Release pull requests pass through exactly the same gates as every other change.
- No personal access token or GitHub App is needed, so there's no extra secret to rotate.
- If release-please starts pushing its branch without an update to the pull request, a run could
  be missed; re-running `ci.yml` by hand on the branch fixes it.

## Alternatives considered

- **A personal access token or a GitHub App token for release-please:** a long-lived secret and
  another account step for the maintainer, for the same result.
- **Letting administrators bypass branch protection for release pull requests:** weakens the
  protection for every pull request.
- **Not requiring checks on the release pull request:** the release commit would reach main
  untested.
