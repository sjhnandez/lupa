/**
 * State for the Stop hook that enforces plan 0.2 rule 6 (ADR 0013): a turn that changed files
 * ends only after `pnpm check:fast` (or `pnpm check`) has passed on exactly those files.
 *
 * Everything is keyed by a content hash of the working tree, so committing checked changes
 * doesn't make them "unchecked" again. State lives in the git directory (per worktree), never in
 * the repository.
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

function git(cwd: string, args: string[], env: Record<string, string> = {}): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

/**
 * A hash of every tracked and untracked file that isn't ignored, as a git tree. The same content
 * gives the same hash whether or not it's committed. Uses a throwaway index, so the real one is
 * never touched.
 */
export function workingTreeHash(cwd: string): string {
  const top = git(cwd, ['rev-parse', '--show-toplevel']);
  const gitDir = git(top, ['rev-parse', '--absolute-git-dir']);
  const tempIndex = join(gitDir, `lupa-tree-index-${String(process.pid)}`);
  const realIndex = join(gitDir, 'index');
  // Starting from the real index lets git reuse its file timestamps instead of rehashing everything.
  if (existsSync(realIndex)) copyFileSync(realIndex, tempIndex);
  try {
    git(top, ['add', '--all', '--', '.'], { GIT_INDEX_FILE: tempIndex });
    return git(top, ['write-tree'], { GIT_INDEX_FILE: tempIndex });
  } finally {
    rmSync(tempIndex, { force: true });
  }
}

function stateDir(cwd: string): string {
  const dir = join(git(cwd, ['rev-parse', '--absolute-git-dir']), 'lupa-claude');
  mkdirSync(dir, { recursive: true });
  return dir;
}

function readText(path: string): string | undefined {
  return existsSync(path) ? readFileSync(path, 'utf8').trim() : undefined;
}

/** Called when a prompt is submitted: the tree as the turn starts. */
export function recordTurnStart(cwd: string): void {
  writeFileSync(join(stateDir(cwd), 'turn-start'), workingTreeHash(cwd));
}

export type CheckMode = 'fast' | 'full';

/** Called by scripts/check.ts when every gate passed on `tree`. */
export function recordChecksPassed(cwd: string, tree: string, mode: CheckMode): void {
  const stamp = { tree, mode, at: new Date().toISOString() };
  writeFileSync(join(stateDir(cwd), 'checks-passed.json'), `${JSON.stringify(stamp)}\n`);
}

function checkedTree(cwd: string): string | undefined {
  const raw = readText(join(stateDir(cwd), 'checks-passed.json'));
  if (raw === undefined) return undefined;
  try {
    const stamp = JSON.parse(raw) as { tree?: unknown };
    return typeof stamp.tree === 'string' ? stamp.tree : undefined;
  } catch {
    return undefined;
  }
}

function headTree(cwd: string): string | undefined {
  try {
    return git(cwd, ['rev-parse', 'HEAD^{tree}']);
  } catch {
    return undefined; // no commits yet
  }
}

/**
 * Whether this turn must run the checks before it ends: the files changed since the turn started
 * (or since the last commit, when the start wasn't recorded), and the checks haven't passed on
 * the content as it is now.
 */
export function turnNeedsChecks(cwd: string): boolean {
  const now = workingTreeHash(cwd);
  const start = readText(join(stateDir(cwd), 'turn-start')) ?? headTree(cwd);
  if (now === start) return false;
  return checkedTree(cwd) !== now;
}

export const STOP_MESSAGE = [
  "Files changed during this turn and the checks haven't passed on them (plan 0.2 rule 6).",
  'Run `pnpm check:fast` now, or the full `pnpm check` if you are about to call a task done, and fix what fails.',
  "If the change needs no checking (for example, you only switched branches) or the checks can't pass yet, say so plainly instead.",
].join(' ');
