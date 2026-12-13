import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  recordChecksPassed,
  recordTurnStart,
  STOP_MESSAGE,
  turnNeedsChecks,
  workingTreeHash,
} from './turn-check-lib.ts';

let repo: string;

function git(...args: string[]): string {
  return execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim();
}

function write(file: string, content: string): void {
  writeFileSync(join(repo, file), content);
}

function commitAll(message: string): void {
  git('add', '--all');
  git('commit', '--quiet', '-m', message);
}

beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), 'lupa-turn-check-'));
  git('init', '--quiet', '-b', 'main');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.com');
  git('config', 'commit.gpgsign', 'false');
  write('.gitignore', 'ignored/\n');
  write('app.ts', 'export const a = 1;\n');
  commitAll('initial');
});

afterEach(() => {
  rmSync(repo, { recursive: true, force: true });
});

describe('workingTreeHash', () => {
  it('is the same before and after committing the same content', () => {
    write('app.ts', 'export const a = 2;\n');
    const before = workingTreeHash(repo);
    commitAll('change');
    expect(workingTreeHash(repo)).toBe(before);
  });

  it('changes when a tracked file changes or an untracked file appears', () => {
    const clean = workingTreeHash(repo);
    write('app.ts', 'export const a = 3;\n');
    const edited = workingTreeHash(repo);
    write('new.ts', 'export {};\n');
    expect(edited).not.toBe(clean);
    expect(workingTreeHash(repo)).not.toBe(edited);
  });

  it('ignores ignored files and leaves the real index alone', () => {
    const clean = workingTreeHash(repo);
    execFileSync('mkdir', ['-p', join(repo, 'ignored')]);
    write('ignored/build.js', 'x');
    write('unstaged.ts', 'export {};\n');
    workingTreeHash(repo);
    expect(git('status', '--porcelain')).toBe('?? unstaged.ts');
    rmSync(join(repo, 'unstaged.ts'));
    expect(workingTreeHash(repo)).toBe(clean);
  });
});

describe('turnNeedsChecks', () => {
  it('is false when nothing changed during the turn', () => {
    recordTurnStart(repo);
    expect(turnNeedsChecks(repo)).toBe(false);
  });

  it('is true when files changed and no checks have passed', () => {
    recordTurnStart(repo);
    write('app.ts', 'export const a = 4;\n');
    expect(turnNeedsChecks(repo)).toBe(true);
  });

  it('is false once the checks passed on exactly the current content, even after a commit', () => {
    recordTurnStart(repo);
    write('app.ts', 'export const a = 5;\n');
    recordChecksPassed(repo, workingTreeHash(repo), 'fast');
    commitAll('checked change');
    expect(turnNeedsChecks(repo)).toBe(false);
  });

  it('is true again when files change after the checks passed', () => {
    recordTurnStart(repo);
    write('app.ts', 'export const a = 6;\n');
    recordChecksPassed(repo, workingTreeHash(repo), 'full');
    write('app.ts', 'export const a = 7;\n');
    expect(turnNeedsChecks(repo)).toBe(true);
  });

  it('is false when the turn reverted its own changes', () => {
    recordTurnStart(repo);
    write('app.ts', 'export const a = 8;\n');
    write('app.ts', 'export const a = 1;\n');
    expect(turnNeedsChecks(repo)).toBe(false);
  });

  it('compares with the last commit when the turn start was not recorded', () => {
    expect(turnNeedsChecks(repo)).toBe(false);
    write('app.ts', 'export const a = 9;\n');
    expect(turnNeedsChecks(repo)).toBe(true);
  });
});

describe('the hook entry point (node scripts/turn-check.ts)', () => {
  function hook(mode: string, input: Record<string, unknown>) {
    return spawnSync(process.execPath, ['scripts/turn-check.ts', mode], {
      input: JSON.stringify(input),
      encoding: 'utf8',
    });
  }

  it('records the turn start silently', () => {
    const result = hook('turn-start', { cwd: repo });
    expect(result.status).toBe(0);
    expect(result.stdout).toBe('');
    write('app.ts', 'export const a = 10;\n');
    expect(turnNeedsChecks(repo)).toBe(true);
  });

  it('blocks the stop with the reminder when the turn changed unchecked files', () => {
    hook('turn-start', { cwd: repo });
    write('app.ts', 'export const a = 11;\n');
    const result = hook('stop', { cwd: repo, stop_hook_active: false });
    expect(result.status).toBe(2);
    expect(result.stderr.trim()).toBe(STOP_MESSAGE);
  });

  it('lets the turn end when it is already continuing because of the hook', () => {
    hook('turn-start', { cwd: repo });
    write('app.ts', 'export const a = 12;\n');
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
