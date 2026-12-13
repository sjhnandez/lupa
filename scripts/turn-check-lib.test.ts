import { execFileSync, spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  recordChecksPassed,
  recordIfUnchanged,
  recordTurnStart,
  stopMessage,
  worktreeOf,
  worktreesNeedingChecks,
  workingTreeHash,
} from './turn-check-lib.ts';

const HOOK = join(import.meta.dirname, 'turn-check.ts');
const SESSION = 'session-a';

let repo: string;

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
}

function write(dir: string, file: string, content: string): void {
  writeFileSync(join(dir, file), content);
}

function commitAll(dir: string, message: string): void {
  git(dir, 'add', '--all');
  git(dir, 'commit', '--quiet', '-m', message);
}

function looseObjects(): string {
  return git(repo, 'count-objects');
}

beforeEach(() => {
  repo = realpathSync(mkdtempSync(join(tmpdir(), 'lupa-turn-check-')));
  git(repo, 'init', '--quiet', '-b', 'main');
  git(repo, 'config', 'user.name', 'Test');
  git(repo, 'config', 'user.email', 'test@example.com');
  git(repo, 'config', 'commit.gpgsign', 'false');
  write(repo, '.gitignore', 'ignored/\n');
  write(repo, 'app.ts', 'export const a = 1;\n');
  commitAll(repo, 'initial');
});

afterEach(() => {
  chmodSync(join(repo, '.git', 'index'), 0o644);
  rmSync(repo, { recursive: true, force: true });
});

describe('workingTreeHash', () => {
  it('is the same before and after committing the same content', () => {
    write(repo, 'app.ts', 'export const a = 2;\n');
    const before = workingTreeHash(repo);
    commitAll(repo, 'change');
    expect(workingTreeHash(repo)).toBe(before);
  });

  it('changes when a tracked file changes or an untracked file appears', () => {
    const clean = workingTreeHash(repo);
    write(repo, 'app.ts', 'export const a = 3;\n');
    const edited = workingTreeHash(repo);
    write(repo, 'new.ts', 'export {};\n');
    expect(edited).not.toBe(clean);
    expect(workingTreeHash(repo)).not.toBe(edited);
  });

  it('notices a same-size edit made in the same second as the last index write', () => {
    // Reproduces a CI failure deterministically: ctime ignored, and the file, its index entry
    // and the index itself all stamped with the same second ("racily clean" in git's terms).
    git(repo, 'config', 'core.trustctime', 'false');
    const second = new Date('2026-01-01T00:00:00Z');
    utimesSync(join(repo, 'app.ts'), second, second);
    git(repo, 'add', 'app.ts');
    utimesSync(join(repo, '.git', 'index'), second, second);
    const clean = workingTreeHash(repo);
    write(repo, 'app.ts', 'export const a = 7;\n'); // same size as the committed line
    utimesSync(join(repo, 'app.ts'), second, second);
    expect(workingTreeHash(repo)).not.toBe(clean);
  });

  it('ignores ignored files and leaves the real index and the object store alone', () => {
    const clean = workingTreeHash(repo);
    const objects = looseObjects();
    mkdirSync(join(repo, 'ignored'));
    write(repo, 'ignored/build.js', 'x');
    write(repo, 'unstaged.ts', 'export {};\n');
    workingTreeHash(repo);
    expect(git(repo, 'status', '--porcelain')).toBe('?? unstaged.ts');
    expect(looseObjects()).toBe(objects);
    rmSync(join(repo, 'unstaged.ts'));
    expect(workingTreeHash(repo)).toBe(clean);
  });
});

describe('worktreesNeedingChecks', () => {
  it('is empty when nothing changed during the turn', () => {
    recordTurnStart(repo, SESSION);
    expect(worktreesNeedingChecks(repo, SESSION)).toEqual([]);
  });

  it('names the worktree when files changed and no checks passed', () => {
    recordTurnStart(repo, SESSION);
    write(repo, 'app.ts', 'export const a = 4;\n');
    expect(worktreesNeedingChecks(repo, SESSION)).toEqual([repo]);
  });

  it('is empty once the checks passed on exactly the current content, even after a commit', () => {
    recordTurnStart(repo, SESSION);
    write(repo, 'app.ts', 'export const a = 5;\n');
    recordChecksPassed(repo, workingTreeHash(repo), 'fast');
    commitAll(repo, 'checked change');
    expect(worktreesNeedingChecks(repo, SESSION)).toEqual([]);
  });

  it('names the worktree again when files change after the checks passed', () => {
    recordTurnStart(repo, SESSION);
    write(repo, 'app.ts', 'export const a = 6;\n');
    recordChecksPassed(repo, workingTreeHash(repo), 'full');
    write(repo, 'app.ts', 'export const a = 7;\n');
    expect(worktreesNeedingChecks(repo, SESSION)).toEqual([repo]);
  });

  it('is empty when the turn reverted its own changes', () => {
    recordTurnStart(repo, SESSION);
    write(repo, 'app.ts', 'export const a = 8;\n');
    write(repo, 'app.ts', 'export const a = 1;\n');
    expect(worktreesNeedingChecks(repo, SESSION)).toEqual([]);
  });

  it('compares with the last commit when the turn start was not recorded', () => {
    expect(worktreesNeedingChecks(repo, SESSION)).toEqual([]);
    write(repo, 'app.ts', 'export const a = 9;\n');
    expect(worktreesNeedingChecks(repo, SESSION)).toEqual([repo]);
  });

  it('notices edits in another worktree, and its own checks clear them', () => {
    const other = join(repo, '..', `${repo.split('/').pop() ?? 'repo'}-wt`);
    git(repo, 'worktree', 'add', '--quiet', '-b', 'feature', other);
    try {
      const wt = worktreeOf(other);
      recordTurnStart(repo, SESSION);
      write(wt, 'app.ts', 'export const a = 10;\n');
      expect(worktreesNeedingChecks(repo, SESSION)).toEqual([wt]);
      recordChecksPassed(wt, workingTreeHash(wt), 'fast');
      expect(worktreesNeedingChecks(repo, SESSION)).toEqual([]);
    } finally {
      rmSync(other, { recursive: true, force: true });
      git(repo, 'worktree', 'prune');
    }
  });

  it('keeps each session to its own turn start', () => {
    recordTurnStart(repo, 'session-a');
    write(repo, 'app.ts', 'export const a = 11;\n');
    recordTurnStart(repo, 'session-b');
    expect(worktreesNeedingChecks(repo, 'session-a')).toEqual([repo]);
    expect(worktreesNeedingChecks(repo, 'session-b')).toEqual([]);
  });

  it('drops the previous turn start when recording a new one fails', () => {
    recordTurnStart(repo, SESSION);
    write(repo, 'app.ts', 'export const a = 12;\n');
    chmodSync(join(repo, '.git', 'index'), 0o000);
    expect(() => {
      recordTurnStart(repo, SESSION);
    }).toThrow();
    chmodSync(join(repo, '.git', 'index'), 0o644);
    // Without a turn start, the comparison falls back to HEAD, which this change differs from.
    expect(existsSync(join(repo, '.git', 'lupa-claude', `turn-start-${SESSION}.json`))).toBe(false);
    expect(worktreesNeedingChecks(repo, SESSION)).toEqual([repo]);
  });
});

describe('recordIfUnchanged', () => {
  it('records the stamp when the files are the ones the gates started on', () => {
    write(repo, 'app.ts', 'export const a = 13;\n');
    const checked = workingTreeHash(repo);
    expect(recordIfUnchanged(repo, checked, 'fast')).toBe(true);
    expect(worktreesNeedingChecks(repo, SESSION)).toEqual([]);
  });

  it('records nothing when the files changed while the gates ran', () => {
    write(repo, 'app.ts', 'export const a = 14;\n');
    const checked = workingTreeHash(repo);
    write(repo, 'app.ts', 'export const a = 15;\n');
    expect(recordIfUnchanged(repo, checked, 'full')).toBe(false);
    expect(worktreesNeedingChecks(repo, SESSION)).toEqual([repo]);
  });
});

describe('the hook entry point (node scripts/turn-check.ts)', () => {
  function hook(mode: string, input: Record<string, unknown>) {
    return spawnSync(process.execPath, [HOOK, mode], {
      input: JSON.stringify({ session_id: SESSION, ...input }),
      encoding: 'utf8',
    });
  }

  it('records the turn start silently', () => {
    const result = hook('turn-start', { cwd: repo });
    expect(result.status).toBe(0);
    expect(result.stdout).toBe('');
    write(repo, 'app.ts', 'export const a = 16;\n');
    expect(worktreesNeedingChecks(repo, SESSION)).toEqual([repo]);
  });

  it('blocks the stop with the reminder when the turn changed unchecked files', () => {
    hook('turn-start', { cwd: repo });
    write(repo, 'app.ts', 'export const a = 17;\n');
    const result = hook('stop', { cwd: repo, stop_hook_active: false });
    expect(result.status).toBe(2);
    expect(result.stderr.trim()).toBe(stopMessage([repo]));
  });

  it('lets the turn end when it is already continuing because of the hook', () => {
    hook('turn-start', { cwd: repo });
    write(repo, 'app.ts', 'export const a = 18;\n');
    expect(hook('stop', { cwd: repo, stop_hook_active: true }).status).toBe(0);
  });

  it('lets the turn end when nothing changed', () => {
    hook('turn-start', { cwd: repo });
    expect(hook('stop', { cwd: repo, stop_hook_active: false }).status).toBe(0);
  });

  it('fails open outside a git repository', () => {
    const notRepo = mkdtempSync(join(tmpdir(), 'lupa-not-a-repo-'));
    try {
      expect(hook('turn-start', { cwd: notRepo }).status).toBe(0);
      expect(hook('stop', { cwd: notRepo, stop_hook_active: false }).status).toBe(0);
    } finally {
      rmSync(notRepo, { recursive: true, force: true });
    }
  });
});
