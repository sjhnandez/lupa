# ADR 0015: release-please opens its pull requests with a fine-grained token

- **Status:** Accepted
- **Date:** 2026-12-13
- **Supersedes:** ADR 0012
- **Plan:** sections 11.3 (every CI job required for merging), 11.4 (release-please, branch protection)

## Context

ADR 0012 tried to get the required checks onto release-please's pull requests by dispatching
`ci.yml` on the release branch. In practice the dispatched run passed on the right commit, but
GitHub refused the merge: "13 of 13 required status checks are expected". Dispatched runs don't
count toward a pull request's required checks. The pull request's own `pull_request` run did
exist, but GitHub held it as "action_required" because a bot opened the pull request, and it
runs only after a maintainer approves it.

## Decision

`release.yml` gives release-please a fine-grained personal access token from the maintainer's
account, stored as the Actions secret `LUPA_PROGRAMMATIC_TOKEN`:

- **Repository access:** only `sjhnandez/lupa`.
- **Permissions:** Contents read and write, Pull requests read and write, Issues read and write
  (release-please labels its pull requests); Metadata read is added automatically.
- **Expiry:** a year at most, with a reminder to rotate it (the runbook, M5, covers rotation).

Pull requests and pushes made with it count as the maintainer's, so `ci.yml` runs on them through the
normal `pull_request` event and the required checks can pass. Until the secret exists, the
workflow falls back to the workflow token, and each release pull request then needs its held CI
run approved by hand. The dispatch step is gone, and `ci.yml` keeps `workflow_dispatch` only for
manual runs.

## Consequences

- Release pull requests go through exactly the same gates as every other change, with nothing to
  approve.
- There is now a long-lived secret. It can only reach this repository's contents, pull requests
  and issues; only `release.yml` uses it, which runs on pushes to `main`, never on pull requests,
  so code from a pull request can't read it.
- Release pull requests and their commits appear as the maintainer's.

## Alternatives considered

- **Approving each release pull request's held run by hand:** no secret, but one more click per
  release, and an approval step the build session must not take.
- **A GitHub App token:** no expiry and a separate bot identity, but more setup (an app, its
  private key as a secret, a token-minting step), and GitHub may hold the app bot's runs the same
  way.
- **Letting administrators bypass the checks for release pull requests:** weakens branch
  protection for everything.
