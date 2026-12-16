import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { checkAuthorship } from './authorship-lib.ts';

const CLAUDE = 'Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>';

let repo: string;

function git(...args: string[]): string {
  return execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim();
}

function commit(file: string, message: string): string {
  const path = join(repo, file);
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, `${message}\n`, { flag: 'a' });
  git('add', '.');
  git('commit', '--quiet', '-m', message);
  return git('rev-parse', 'HEAD');
}

beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), 'lupa-authorship-'));
  git('init', '--quiet', '-b', 'main');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.com');
  git('config', 'commit.gpgsign', 'false');
  // M0: the stub is committed by the build session, before the handover.
  commit('src/ai/index.ts', `chore: add the stub\n\n${CLAUDE}`);
});

afterEach(() => {
  rmSync(repo, { recursive: true, force: true });
});

describe('checkAuthorship', () => {
  it('enforces nothing before the ai-handover tag exists', () => {
    commit('src/ai/index.ts', `feat: more AI code\n\n${CLAUDE}`);
    expect(checkAuthorship({ cwd: repo, head: 'HEAD' })).toEqual({ enforced: false });
  });

  describe('after the handover', () => {
    beforeEach(() => {
      git('tag', 'ai-handover');
    });

    it("passes the maintainer's commits to src/ai/ and Claude's commits elsewhere", () => {
      commit('src/ai/parse.ts', 'feat: parse questions');
      commit('src/core/spec.ts', `feat: add the spec\n\n${CLAUDE}`);
      expect(checkAuthorship({ cwd: repo, head: 'HEAD' })).toEqual({
        enforced: true,
        violations: [],
      });
    });

    it('ignores the stub committed before the tag', () => {
      expect(checkAuthorship({ cwd: repo, head: 'HEAD' })).toEqual({
        enforced: true,
        violations: [],
      });
    });

    it('flags a commit on main that touches src/ai/ with a Claude co-author', () => {
      const bad = commit('src/ai/index.ts', `fix: tweak the prompt\n\n${CLAUDE}`);
      const result = checkAuthorship({ cwd: repo, head: 'HEAD' });
      expect(result).toMatchObject({ enforced: true, violations: [{ sha: bad }] });
    });

    it('reads the trailer case-insensitively', () => {
      const bad = commit(
        'src/ai/index.ts',
        'fix: x\n\nco-authored-by: claude <noreply@anthropic.com>',
      );
      expect(checkAuthorship({ cwd: repo, head: 'HEAD' })).toMatchObject({
        violations: [{ sha: bad }],
      });
    });

    it("doesn't treat src/ai-contract/ as src/ai/", () => {
      commit('src/ai-contract/fake.ts', `feat: extend the fake\n\n${CLAUDE}`);
      expect(checkAuthorship({ cwd: repo, head: 'HEAD' })).toMatchObject({ violations: [] });
    });

    it('flags every Claude commit in a pull request that touches src/ai/, even ones elsewhere', () => {
      const base = git('rev-parse', 'HEAD');
      git('switch', '--quiet', '-c', 'feature');
      commit('src/ai/parse.ts', 'feat: parse questions');
      const helper = commit('src/core/helper.ts', `feat: a helper\n\n${CLAUDE}`);
      const result = checkAuthorship({ cwd: repo, head: 'HEAD', base });
      expect(result).toMatchObject({ enforced: true, violations: [{ sha: helper }] });
    });

    it('allows Claude commits in a pull request that leaves src/ai/ alone', () => {
      const base = git('rev-parse', 'HEAD');
      git('switch', '--quiet', '-c', 'feature');
      commit('src/core/helper.ts', `feat: a helper\n\n${CLAUDE}`);
      expect(checkAuthorship({ cwd: repo, head: 'HEAD', base })).toMatchObject({
        violations: [],
      });
    });
  });
});
