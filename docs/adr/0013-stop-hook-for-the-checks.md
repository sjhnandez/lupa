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

- **UserPromptSubmit** records a content hash of the working tree as the turn starts: every
  tracked and untracked file that isn't ignored, written as a git tree through a throwaway index.
  The same content gives the same hash whether or not it is committed.
- `scripts/check.ts` records the hash it checked when `pnpm check:fast` or `pnpm check` passes,
  and only if the files didn't change while the gates ran.
- **Stop** exits with code 2, so the turn continues with a reminder, when the tree changed during
  the turn and the checks haven't passed on exactly the current content.

State lives in the git directory (`.git/lupa-claude/`, per worktree), never in the repository.

## Consequences

- A turn that edits files can't end silently unchecked: the session runs `pnpm check:fast`, or
  explains why it can't (for example, it only switched branches, or the work is unfinished).
- It can never trap a session. When the turn is already continuing because of this hook
  (`stop_hook_active`), it lets the turn end; any error inside it lets the turn end too. The
  turn-start hook always exits 0 and prints nothing, because its output would join the prompt.
- It asks for the fast checks, not the full `pnpm check` (which takes minutes and needs Docker).
  Calling a task done still requires the full run, as rule 6 says.
- Each hook adds about a tenth of a second per prompt and per stop.
- Edits made outside the session during a turn also count as changes; the hook then asks once.

## Alternatives considered

- **Installing ECC:** dozens of hooks and hundreds of skills, duplicating our gates and blurring
  the authorship story (plan 11.5 keeps the harness small and readable).
- **Running `pnpm check:fast` inside the Stop hook:** a 15-second wait on every stop, even when
  the session just ran the checks.
- **A warning without blocking:** Stop hooks' warnings aren't shown to the model, so it would
  change nothing.
