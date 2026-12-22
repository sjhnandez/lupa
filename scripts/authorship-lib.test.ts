import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { checkAuthorship, HANDOVER_COMMIT } from './authorship-lib.ts';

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

    it('flags a tag that has moved from the commit it was put on', () => {
      const handover = git('rev-parse', 'HEAD');
      commit('src/ai/index.ts', `fix: tweak the prompt\n\n${CLAUDE}`);
      const moved = git('rev-parse', 'HEAD');
      git('tag', '--force', 'ai-handover');
      const result = checkAuthorship({ cwd: repo, head: 'HEAD', handover });
      expect(result).toMatchObject({ enforced: true, violations: [{ sha: moved }] });
      expect(result.enforced && result.violations[0]?.reason).toContain('must stay there');
      expect(checkAuthorship({ cwd: repo, head: 'HEAD', handover: moved })).toMatchObject({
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

describe('the CI job', () => {
  const SCRIPT = join(import.meta.dirname, 'authorship.ts');

  /** Runs `node scripts/authorship.ts` in the test repository, as CI does on main. */
  function job(handover = tagged()) {
    const { status, stdout, stderr } = spawnSync(process.execPath, [SCRIPT], {
      cwd: repo,
      encoding: 'utf8',
      env: {
        ...process.env,
        HEAD_SHA: 'HEAD',
        BASE_SHA: '',
        ...(handover && { AUTHORSHIP_HANDOVER_COMMIT: handover }),
      },
    });
    return { status, output: stdout + stderr };
  }

  /** Where the tag points, if it exists. */
  const tagged = () => {
    try {
      return git('rev-parse', '--verify', '--quiet', 'ai-handover^{commit}');
    } catch {
      return undefined;
    }
  };

  it('fails when the tag has moved', () => {
    git('tag', 'ai-handover');
    const handover = tagged();
    commit('src/ai/index.ts', `fix: tweak the prompt\n\n${CLAUDE}`);
    git('tag', '--force', 'ai-handover');
    const { status, output } = job(handover);
    expect(status).toBe(1);
    expect(output).toContain('must stay there');
  });

  it('holds the tag to the commit of the handover on main', () => {
    git('tag', 'ai-handover');
    const { status, output } = job('');
    expect(status).toBe(1);
    expect(output).toContain(`put on ${HANDOVER_COMMIT.slice(0, 12)}`);
  });

  it('fails when the tag is missing, rather than pass with nothing checked', () => {
    const { status, output } = job();
    expect(status).toBe(1);
    expect(output).toContain("The ai-handover tag isn't in this clone");
  });

  it('says that it is enforced, and passes, when nothing breaks the rule', () => {
    git('tag', 'ai-handover');
    commit('src/ai/parse.ts', 'feat: parse questions');
    const { status, output } = job();
    expect(status).toBe(0);
    expect(output).toContain('Enforced since ai-handover');
  });

  it('fails on a commit co-authored by Claude in src/ai/ after the tag', () => {
    git('tag', 'ai-handover');
    const bad = commit('src/ai/index.ts', `fix: tweak the prompt\n\n${CLAUDE}`);
    const { status, output } = job();
    expect(status).toBe(1);
    expect(output).toContain(bad.slice(0, 12));
  });
});
