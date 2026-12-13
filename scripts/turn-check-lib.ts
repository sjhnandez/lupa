/**
 * State for the Stop hook that enforces plan 0.2 rule 6 (ADR 0013): a turn that changed files
 * ends only after `pnpm check:fast` (or `pnpm check`) has passed on exactly those files.
 *
 * Everything is keyed by a content hash of each working tree, so committing checked changes
 * doesn't make them "unchecked" again. Every worktree of the repository is watched, since task
 * work happens in worktrees (CLAUDE.md). State lives in the shared git directory, never in the
 * repository, and the turn start is kept per Claude Code session.
 */
import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function git(cwd: string, args: string[], env: Record<string, string> = {}): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

/** The worktree that contains `cwd`, as an absolute path. */
export function worktreeOf(cwd: string): string {
  return realpathSync(git(cwd, ['rev-parse', '--show-toplevel']));
}

/**
 * A hash of every tracked and untracked file that isn't ignored, as a git tree. The same content
 * gives the same hash whether or not it's committed. It uses a throwaway index and a throwaway
 * object directory, so neither the real index nor `.git/objects` is touched. (Files marked
 * skip-worktree or assume-unchanged aren't re-read; Lupa uses neither.)
 */
export function workingTreeHash(cwd: string): string {
  const top = worktreeOf(cwd);
  const gitDir = git(top, ['rev-parse', '--absolute-git-dir']);
  const objects = git(top, ['rev-parse', '--path-format=absolute', '--git-path', 'objects']);
  const scratch = mkdtempSync(join(tmpdir(), 'lupa-tree-'));
  const realIndex = join(gitDir, 'index');
  const tempIndex = join(scratch, 'index');
  // git treats a missing object directory as "not a git repository", so it must exist.
  const tempObjects = join(scratch, 'objects');
  mkdirSync(tempObjects);
  const env = {
    GIT_INDEX_FILE: tempIndex,
    GIT_OBJECT_DIRECTORY: tempObjects,
    GIT_ALTERNATE_OBJECT_DIRECTORIES: objects,
  };
  try {
    // Starting from the real index lets git reuse its file timestamps instead of rehashing.
    // The copy must keep the index's own timestamp: git re-reads "racily clean" files (changed
    // in the same second the index was written) by comparing against it, and a fresh copy would
    // make such an edit look unchanged. Truncation to milliseconds only makes git re-read more.
    if (existsSync(realIndex)) {
      copyFileSync(realIndex, tempIndex);
      const { atimeMs, mtimeMs } = statSync(realIndex);
      utimesSync(tempIndex, atimeMs / 1000, mtimeMs / 1000);
    }
    git(top, ['add', '--all', '--', '.'], env);
    return git(top, ['write-tree'], env);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

/** Every worktree of the repository that still exists on disk. */
export function worktrees(cwd: string): string[] {
  return git(cwd, ['worktree', 'list', '--porcelain'])
    .split('\n')
    .filter((line) => line.startsWith('worktree '))
    .map((line) => line.slice('worktree '.length))
    .filter((path) => existsSync(path))
    .map((path) => realpathSync(path));
}

type Trees = Record<string, string>;

function allTrees(cwd: string): Trees {
  return Object.fromEntries(worktrees(cwd).map((path) => [path, workingTreeHash(path)]));
}

function stateDir(cwd: string): string {
  const common = git(cwd, ['rev-parse', '--path-format=absolute', '--git-common-dir']);
  const dir = join(common, 'lupa-claude');
  mkdirSync(dir, { recursive: true });
  return dir;
}

function readJson(path: string): unknown {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as unknown;
  } catch {
    return undefined;
  }
}

function turnStartFile(cwd: string, sessionId: string): string {
  const safe = sessionId.replace(/[^\w-]/g, '_').slice(0, 80) || 'default';
  return join(stateDir(cwd), `turn-start-${safe}.json`);
}

const TWO_DAYS_MS = 2 * 24 * 60 * 60 * 1000;

/**
 * Called when a prompt is submitted: every worktree's tree as the turn starts. The previous
 * record is deleted first, so if hashing fails the Stop hook falls back to HEAD rather than to a
 * stale turn. Records from sessions idle for two days are pruned.
 */
export function recordTurnStart(cwd: string, sessionId: string): void {
  const file = turnStartFile(cwd, sessionId);
  rmSync(file, { force: true });
  const dir = stateDir(cwd);
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (name.startsWith('turn-start-') && Date.now() - statSync(path).mtimeMs > TWO_DAYS_MS) {
      rmSync(path, { force: true });
    }
  }
  writeFileSync(file, `${JSON.stringify(allTrees(cwd))}\n`);
}

export type CheckMode = 'fast' | 'full';
type Stamp = { tree: string; mode: CheckMode; at: string };

function checksFile(cwd: string): string {
  return join(stateDir(cwd), 'checks-passed.json');
}

function readStamps(cwd: string): Record<string, Stamp> {
  const raw = readJson(checksFile(cwd));
  return raw !== null && typeof raw === 'object' ? (raw as Record<string, Stamp>) : {};
}

/** Records that every gate passed on `tree` in the worktree containing `cwd`. */
export function recordChecksPassed(cwd: string, tree: string, mode: CheckMode): void {
  const stamps = readStamps(cwd);
  stamps[worktreeOf(cwd)] = { tree, mode, at: new Date().toISOString() };
  writeFileSync(checksFile(cwd), `${JSON.stringify(stamps)}\n`);
}

/**
 * Called by scripts/check.ts after every gate passed. Records the stamp only if the files are
 * still the ones the gates started on (`checkedTree`); returns whether it did.
 */
export function recordIfUnchanged(cwd: string, checkedTree: string, mode: CheckMode): boolean {
  if (workingTreeHash(cwd) !== checkedTree) return false;
  recordChecksPassed(cwd, checkedTree, mode);
  return true;
}

function headTree(cwd: string): string | undefined {
  try {
    return git(cwd, ['rev-parse', 'HEAD^{tree}']);
  } catch {
    return undefined; // no commits yet
  }
}

/**
 * The worktrees whose files changed during this session's turn (or since their last commit,
 * when the start wasn't recorded) and haven't passed the checks as they are now.
 */
export function worktreesNeedingChecks(cwd: string, sessionId: string): string[] {
  const start = (readJson(turnStartFile(cwd, sessionId)) ?? {}) as Trees;
  const stamps = readStamps(cwd);
  return Object.entries(allTrees(cwd))
    .filter(([path, now]) => now !== (start[path] ?? headTree(path)))
    .filter(([path, now]) => stamps[path]?.tree !== now)
    .map(([path]) => path);
}

export function stopMessage(paths: string[]): string {
  return [
    `Files changed during this turn and the checks haven't passed on them, in ${paths.join(', ')} (plan 0.2 rule 6).`,
    'Run `pnpm check:fast` there now, or the full `pnpm check` if you are about to call a task done, and fix what fails.',
    "If the change needs no checking (for example, you only switched branches) or the checks can't pass yet, say so plainly instead.",
  ].join(' ');
}
