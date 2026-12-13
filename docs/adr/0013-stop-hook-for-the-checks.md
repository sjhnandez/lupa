# ADR 0013: A Stop hook asks for the checks before a turn that changed files ends

- **Status:** Accepted
- **Date:** 2026-12-13
- **Plan:** sections 0.2 (rule 6: run `pnpm check` before calling anything done), 11.5 (hooks)

## Context

Rule 6 depends on the build session remembering to run the checks. Reviewing the ECC agent
harness (a large third-party plugin) suggested one idea worth borrowing without installing the
plugin: a hook at the end of each turn that verifies the work. An AgentShield scan of `.claude/`
(docs/audits/agentshield-2026-12-13.md) flagged the missing Stop hook as well.

## Decision

Two small hooks in `.claude/settings.json`, both implemented in `scripts/turn-check.ts` (no new
dependency):

- **UserPromptSubmit** records, for every worktree of the repository, a content hash of its
  files as the turn starts: every tracked and untracked file that isn't ignored, written as a git
  tree through a throwaway index and a throwaway object directory, so neither the real index nor
  `.git/objects` changes. The same content gives the same hash whether or not it is committed.
  The record is per Claude Code session, and the old one is deleted before a new one is written.
- `scripts/check.ts` records the hash it checked, for its own worktree, when `pnpm check:fast` or
  `pnpm check` passes, and only if the files didn't change while the gates ran.
- **Stop** exits with code 2, so the turn continues with a reminder naming the worktrees, when
  any worktree changed during the turn and the checks haven't passed on its current content.

State lives in the shared git directory (`.git/lupa-claude/`), never in the repository. Every
worktree is watched because task work happens in worktrees (CLAUDE.md), and an edit there by
absolute path wouldn't change the session's own directory.

## Consequences

- A turn that edits files can't end silently unchecked: the session runs `pnpm check:fast`, or
  explains why it can't (for example, it only switched branches, or the work is unfinished).
- It can never trap a session. When the turn is already continuing because of this hook
  (`stop_hook_active`), it lets the turn end; any error inside it lets the turn end too. The
  turn-start hook always exits 0 and prints nothing, because its output would join the prompt.
- It asks for the fast checks, not the full `pnpm check` (which takes minutes and needs Docker).
  Calling a task done still requires the full run, as rule 6 says.
- Each hook adds about a tenth of a second per prompt and per stop on this repository (measured:
  0.09–0.10 s); the cost grows with the number of worktrees and untracked files.
- If recording a turn's start fails, the Stop hook compares with each worktree's last commit
  instead of with a stale turn.
- Edits made outside the session during a turn also count as changes; the hook then asks once.
- Files marked skip-worktree or assume-unchanged aren't re-read; Lupa uses neither.

## Alternatives considered

- **Installing ECC:** dozens of hooks and hundreds of skills, duplicating our gates and blurring
  the authorship story (plan 11.5 keeps the harness small and readable).
- **Running `pnpm check:fast` inside the Stop hook:** a 15-second wait on every stop, even when
  the session just ran the checks.
- **A warning without blocking:** Stop hooks' warnings aren't shown to the model, so it would
  change nothing.
