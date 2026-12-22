# Contributing

Lupa is a portfolio project with one maintainer and one build agent,
Claude Code. Issues and suggestions are welcome; pull requests from others are read but may
not be merged, because the project's point is to show how it was built.

## How work is done

The plan in [docs/plan.md](docs/plan.md) is the source of truth. Each task:

1. starts from an issue with acceptance criteria;
2. is built on a short-lived branch named `m<milestone>/<task>`, one task per pull request;
3. ships its tests and docs in the same pull request, with every user-facing string in English
   and Spanish;
4. passes `pnpm check` locally and every CI job;
5. is squash-merged by Claude Code once CI is green and its `/code-review` findings are fixed
   ([ADR 0016](docs/adr/0016-the-session-merges-its-own-pull-requests.md)). Pull requests that touch
   `src/ai/` are merged by the maintainer.

## Rules that are enforced

- **`src/ai/` is written by the maintainer only.** Claude Code can read and review it but not change
  it; the `authorship` CI job fails any pull request that touches `src/ai/` with a commit
  co-authored by Claude ([ADR 0010](docs/adr/0010-authorship-boundary-and-model-selection.md)).
- **Conventional Commits**, checked by commitlint on every commit (`feat:`, `fix:`, `docs:`,
  `test:`, `chore:`, `ci:`, `refactor:`). Pull request titles follow the same format: they become
  the squash commit, and release-please builds the changelog from them.
- **No new dependency without an ADR** (`docs/adr/`), with an exact version.
- **Accessibility:** every UI change passes axe (in Storybook and Playwright) and the keyboard
  checks.
- **Interpretation rules** change only together with the eval cases that depend on them.
- **No secrets in the repository.** gitleaks runs before every commit and in CI.

## Setting up

```sh
mise install        # Node 24.24.0, pnpm 12.29.0, gitleaks 8.30.1
pnpm install        # also installs the git hooks (lefthook)
pnpm dev            # http://localhost:3100, with the fake AI
pnpm check          # every local gate
```

Playwright needs its browsers and system libraries (`pnpm exec playwright install --with-deps`).
The visual tests and Testcontainers need Docker.
