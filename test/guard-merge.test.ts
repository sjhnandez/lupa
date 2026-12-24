import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// The guard that lets the session merge its own pull requests but never one that touches
// src/ai/, and never with --admin (ADR 0016). Exit code 2 blocks. A stub `gh` on PATH stands in
// for GitHub: it logs every call and lists the files in GH_FILES.
const GUARD = '.claude/hooks/guard-merge.sh';

let dir: string;
let log: string;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'guard-merge-'));
  log = join(dir, 'gh.log');
  const stub = join(dir, 'gh');
  writeFileSync(
    stub,
    [
      '#!/usr/bin/env bash',
      'echo "$*" >> "$GH_LOG"; echo "in $PWD" >> "$GH_LOG"',
      'if [ -n "$GH_FAIL" ]; then echo "HTTP 502" >&2; exit 1; fi',
      'case "$1 $2" in',
      `  "pr view") echo '{"number":7,"url":"https://github.com/owner/repo/pull/7"}' ;;`,
      '  "api "*) for f in $GH_FILES; do echo "$f"; done ;;',
      'esac',
    ].join('\n'),
  );
  chmodSync(stub, 0o755);
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

function run(command: string, env: { files?: string; fail?: boolean; cwd?: string } = {}) {
  writeFileSync(log, '');
  const input = JSON.stringify({ tool_name: 'Bash', tool_input: { command }, cwd: env.cwd });
  const result = spawnSync('bash', [GUARD], {
    input,
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${dir}:${process.env.PATH ?? ''}`,
      GH_LOG: log,
      GH_FILES: env.files ?? 'src/core/spec.ts docs/plan.md',
      GH_FAIL: env.fail === true ? '1' : '',
    },
  });
  return { status: result.status, stderr: result.stderr, calls: readFileSync(log, 'utf8') };
}

describe('guard-merge', () => {
  it("isn't blind to what comes after a comment", () => {
    expect(run('echo hi # a note\ngh pr merge 7 --admin').status).toBe(2);
    expect(run('echo hi # a note\ngh pr merge 7', { files: 'src/ai/index.ts' }).status).toBe(2);
    expect(run('echo hi # a note\ngh pr merge 7 --squash').status).toBe(0);
  });

  it.each([
    'gh pr merge 7 --squash',
    'gh pr merge --squash',
    'gh pr merge https://github.com/owner/repo/pull/7 --squash --delete-branch',
    'gh pr merge -R owner/repo 7 --squash',
    'gh pr merge 7 --squash --auto',
    'for ((i = 0; i < 3; i++)) { echo $i; }; gh pr merge 7',
    'gh pr merge --squash && git checkout main',
    'gh pr merge --squash --delete-branch && git switch main && git pull',
    '(N=7; gh pr merge $N)',
  ])('allows %s when no file is under src/ai/', (command) => {
    const result = run(command);
    expect(result.status).toBe(0);
    expect(result.calls).toContain('pulls/7/files');
  });

  it.each([
    'src/ai/index.ts',
    'src/ai/prompts/parse.ts',
    // A rename out of src/ai/ is listed with its old path as well.
    'src/ai/old.ts src/core/old.ts',
  ])('blocks a merge whose files include %s', (files) => {
    const result = run('gh pr merge 7 --squash', { files: `docs/plan.md ${files}` });
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('touches src/ai/');
  });

  it('allows src/ai-contract/, which is ours', () => {
    expect(run('gh pr merge 7 --squash', { files: 'src/ai-contract/fake.ts' }).status).toBe(0);
  });

  it('passes the target and the repository to gh, not a flag value', () => {
    const { calls } = run('gh pr merge --subject "fix: 12" -R owner/repo 7 --squash');
    expect(calls).toContain('pr view 7 -R owner/repo --json number,url');
  });

  it('checks a merge anywhere in a chain of commands', () => {
    const command = 'pnpm check && gh pr merge 7 --squash; git pull';
    expect(run(command, { files: 'src/ai/index.ts' }).status).toBe(2);
    expect(run(`echo $(gh pr merge 7 --squash)`, { files: 'src/ai/index.ts' }).status).toBe(2);
  });

  it.each([
    "echo hi # it's a note\ngh pr merge 7",
    "bash <<'EOF'\ngh pr merge 7\nEOF",
    "cat <<'EOF' | bash\ngh pr merge 7\nEOF",
    "bash -c 'gh pr merge 7'",
    "echo 'gh pr merge 7' | sh",
    'echo "$(gh pr merge 7)"',
    'gh pr -R owner/repo merge 7',
    'gh -R owner/repo pr merge 7',
    'GH_REPO=owner/repo gh pr merge 7',
    'if pnpm test; then gh pr merge 7; fi',
    'ship() { gh pr merge 7; }; ship',
    'for n in 7 8; do gh pr merge $n; done',
    "gh pr mer''ge 7",
    'for a in view merge; do gh pr $a 7; done',
    "trap 'gh pr merge 7' EXIT",
    "flock /tmp/l -c 'gh pr merge 7'",
    'command gh pr merge 7',
    'cmd=(gh pr merge 7); "${cmd[@]}"',
    "printf 'gh pr merge %s --squash\\n' 7 | bash",
    'GH=$(command -v gh); $GH pr merge 7',
    "bash --rcfile /dev/null -c 'gh pr merge 7'",
    'bash -c "$(cat <<\'EOF\'\ngh pr merge 7\nEOF\n)"',
  ])('finds the merge in %j', (command) => {
    const result = run(command, { files: 'src/ai/index.ts' });
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('touches src/ai/');
    expect(run(command).status).toBe(0);
  });

  it.each([
    'gh pr merge $N --squash',
    'gh pr merge 7 $FLAGS',
    'echo 7 | xargs gh pr merge --squash',
    'cd "$X" && gh pr merge 7',
    'gh pr $ACTION 7',
    'if pnpm test; then N=5; fi; gh pr merge $N --squash',
    'gh pr merge ${N:-7}',
    '(N=5); gh pr merge $N',
    'echo x | N=5; gh pr merge $N',
    'while x; do gh pr merge --squash; git switch other; done',
    'echo 7 | timeout 60 xargs gh pr merge --squash',
    'gh pr checkout 12 && gh pr merge --squash',
    'git switch other; gh pr merge --squash',
  ])('blocks %s: which pull request, or how, cannot be told', (command) => {
    const result = run(command);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain("can't tell which");
    expect(result.calls).toBe('');
  });

  it('checks every pull request that a loop merges', () => {
    const { status, calls } = run('for n in 7 8; do gh pr merge $n --squash; done');
    expect(status).toBe(0);
    expect(calls).toContain('pr view 7');
    expect(calls).toContain('pr view 8');
  });

  it('checks every pull request of a range, and none that a counter reaches unseen', () => {
    const { calls } = run('for n in 16{5..7}; do gh pr merge $n --squash; done');
    for (const number of [165, 166, 167]) expect(calls).toContain(`pr view ${number}`);
    for (const command of [
      'n=165; while [ $n -lt 168 ]; do gh pr merge $n; ((n++)); done',
      'n=165; while [ $n -lt 168 ]; do gh pr merge $n; let n++; done',
      'for ((n = 165; n < 168; n++)); do gh pr merge $n; done',
      'n=165; : $((n += 1)); gh pr merge $n',
    ]) {
      expect(run(command).status, command).toBe(2);
    }
  });

  it('checks the arguments of a function with and without a shift that may be skipped', () => {
    const { calls } = run('m() { [ "$1" = -q ] && shift; gh pr merge "$@"; }; m 5 --squash');
    expect(calls).toContain('pr view 5 --json');
  });

  it('asks from the folder that the merge runs in', () => {
    const inFolder = realpathSync(dir);
    expect(run(`cd ${inFolder} && gh pr merge --squash`).calls).toContain(`in ${inFolder}`);
    expect(run('gh pr merge --squash', { cwd: inFolder }).calls).toContain(`in ${inFolder}`);
    // It may still be in the first folder if cd is skipped, so both are asked about.
    const { calls } = run(`true || cd ${inFolder}; gh pr merge 7`);
    expect(calls).toContain(`in ${inFolder}`);
    expect(calls).toContain(`in ${process.cwd()}`);
  });

  it('asks about the repository that GH_REPO names', () => {
    expect(run('export GH_REPO=owner/repo; gh pr merge 7').calls).toContain('view 7 -R owner/repo');
    expect(run('export GH_REPO=$X; gh pr merge 7').status).toBe(2);
    // Without export gh doesn't see it, so this folder's repository is asked about too.
    expect(run('GH_REPO=owner/repo; gh pr merge 7').calls).toContain('view 7 --json');
  });

  it.each([
    "F='--squash --admin'; gh pr merge 7 $F",
    'cmd=(gh pr merge 5 --admin); "${cmd[@]}"',
    'args=(pr merge 5 --admin); gh "${args[@]}"',
    'm() { gh "${@}"; }; m pr merge 5 --admin',
    "trap 'gh pr merge 7 --admin' EXIT",
    'm() { gh pr merge "$@"; }; m 7 --admin',
  ])('finds --admin in %j', (command) => {
    const result = run(command);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('--admin');
  });

  it('blocks --admin without asking GitHub', () => {
    const result = run('gh pr merge 7 --squash --admin');
    expect(result.status).toBe(2);
    expect(result.calls).toBe('');
  });

  it.each([
    'gh api -X PUT repos/owner/repo/pulls/7/merge -f merge_method=squash',
    `gh api graphql -f query='mutation { mergePullRequest(input: {pullRequestId: "x"}) { clientMutationId } }'`,
    `gh api graphql -f query='mutation { enablePullRequestAutoMerge(input: {pullRequestId: "x"}) { clientMutationId } }'`,
    'curl -X PUT https://api.github.com/repos/owner/repo/pulls/7/merge',
    'gh api graphql --input - <<\'EOF\'\n{"query":"mutation { mergePullRequest }"}\nEOF',
    'cat <<\'EOF\' | gh api graphql --input -\n{"query":"mutation { mergePullRequest }"}\nEOF',
    "gh api -X PUT repos/owner/repo/pulls/7/mer''ge",
    'gh api -X PUT ${u:-repos/owner/repo/pulls/7/merge}',
    'gh api graphql -f query="$(cat <<\'EOF\'\nmutation { mergePullRequest }\nEOF\n)"',
  ])('blocks merging through the API: %s', (command) => {
    expect(run(command).status).toBe(2);
  });

  it('fails closed when GitHub cannot be asked', () => {
    const result = run('gh pr merge 7 --squash', { fail: true });
    expect(result.status).toBe(2);
    expect(result.stderr).toContain("couldn't ask GitHub");
  });

  it('fails closed on a command it cannot split', () => {
    expect(run(`gh pr merge 7 --subject 'unclosed`).status).toBe(2);
  });

  it.each([
    'git merge origin/main',
    'gh pr view 7 --json mergeable,mergeStateStatus',
    'echo "gh pr merge 7"',
    'git commit -F - <<EOF\ndocs: why gh pr merge 7 --admin is blocked\nEOF',
    "git commit -F - <<'EOF'\ndocs: it's what mergePullRequest does\nEOF",
    'pnpm test',
  ])('lets %s run without asking GitHub', (command) => {
    const result = run(command);
    expect(result.status).toBe(0);
    expect(result.calls).toBe('');
  });

  it('runs before every Bash call (.claude/settings.json)', () => {
    const settings: unknown = JSON.parse(readFileSync('.claude/settings.json', 'utf8'));
    const hooks: unknown =
      typeof settings === 'object' && settings !== null && 'hooks' in settings
        ? settings.hooks
        : undefined;
    const preToolUse: unknown =
      typeof hooks === 'object' && hooks !== null && 'PreToolUse' in hooks
        ? hooks.PreToolUse
        : undefined;
    expect(preToolUse).toContainEqual({
      matcher: 'Bash',
      hooks: [{ type: 'command', command: '"$CLAUDE_PROJECT_DIR"/.claude/hooks/guard-merge.sh' }],
    });
  });

  it('ignores tools other than Bash', () => {
    const input = JSON.stringify({ tool_name: 'Write', tool_input: { file_path: 'x.md' } });
    expect(spawnSync('bash', [GUARD], { input, encoding: 'utf8' }).status).toBe(0);
  });
});
