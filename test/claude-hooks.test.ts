import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

// The guard that keeps the build session out of src/ai/ (plan 11.5, 11.7). Exit code 2 blocks.
const GUARD = '.claude/hooks/guard-src-ai.sh';

function guard(
  toolName: string,
  toolInput: Record<string, string>,
  cwd = process.cwd(),
): number | null {
  const input = JSON.stringify({ tool_name: toolName, tool_input: toolInput, cwd });
  return spawnSync('bash', [GUARD], { input, encoding: 'utf8' }).status;
}

const bash = (command: string, cwd?: string) => guard('Bash', { command }, cwd);
const below = (folder: string) => join(process.cwd(), folder);

describe('guard-src-ai: file tools', () => {
  it.each(['Edit', 'Write', 'MultiEdit'])('blocks %s under src/ai/', (tool) => {
    expect(guard(tool, { file_path: '/home/x/lupa/src/ai/index.ts' })).toBe(2);
    expect(guard(tool, { file_path: 'src/ai/prompts/parse.ts' })).toBe(2);
  });

  it.each(['src//ai/x.ts', 'src/./ai/x.ts', '/home/x/lupa/src/core/../ai/x.ts', './src/ai'])(
    'normalizes the path %s before checking it',
    (path) => {
      expect(guard('Write', { file_path: path })).toBe(2);
    },
  );

  it('blocks notebooks under src/ai/', () => {
    expect(guard('NotebookEdit', { notebook_path: 'src/ai/scratch.ipynb' })).toBe(2);
  });

  it('allows file tools everywhere else, including src/ai-contract/', () => {
    expect(guard('Edit', { file_path: '/home/x/lupa/src/ai-contract/fake.ts' })).toBe(0);
    expect(guard('Write', { file_path: 'src/core/spec.ts' })).toBe(0);
    expect(guard('Write', { file_path: 'docs/ai-contract.md' })).toBe(0);
  });
});

describe('guard-src-ai: shell commands', () => {
  it.each([
    // Direct writes
    "echo 'x' > src/ai/index.ts",
    'printf x >>src/ai/index.ts',
    'cat <<EOF > src/ai/index.ts\nexport {};\nEOF',
    'cat notes.md | tee src/ai/notes.md',
    "sed -i 's/a/b/' src/ai/index.ts",
    "sed -n 'w src/ai/copy.ts' notes.md",
    "perl -pi -e 's/a/b/' src/ai/index.ts",
    'mv src/ai/index.ts src/ai/old.ts',
    'cp template.ts src/ai/index.ts',
    'rm -rf src/ai',
    'touch src/ai/new.ts',
    'mkdir -p src/ai/prompts',
    'dd if=/dev/zero of=src/ai/index.ts count=1',
    'cd /tmp && rm "src/ai/index.ts"',
    // Ways around a path check (found in review)
    'cd src/ai && echo x > index.ts',
    'cd src && echo x > ai/index.ts',
    "python3 -c \"open('src/ai/x.ts', 'w').write('x')\"",
    "node -e \"require('fs').writeFileSync('src/ai/x.ts', '')\"",
    'git -C . checkout main -- src/ai/index.ts',
    'git checkout main -- src/ai/index.ts',
    'git restore src/ai',
    'git diff --output=src/ai/patch.txt',
    'curl -o src/ai/x.ts https://example.com/x.ts',
    'tar -xf bundle.tar -C src/ai',
    'find src/ai -name "*.ts" -delete',
    'find src/ai -type f | xargs rm',
    'echo `rm src/ai/index.ts`',
    'echo $(rm src/ai/index.ts)',
    'x=src/ai; echo y > $x/z.ts',
    'cat src//ai/index.ts > src//ai/copy.ts',
    'rm -rf src/*',
    'rm -rf src',
    'cat src/ai/index.ts\nrm -rf notes',
  ])('blocks %j', (command) => {
    expect(bash(command)).toBe(2);
  });

  it.each([
    'cat src/ai/index.ts',
    'grep -rn createAi src/ai/',
    'git diff main -- src/ai',
    'git log --format=%B -- src/ai/',
    'git -C /home/x/lupa --no-pager log -- src/ai',
    'ls src/ai 2>&1',
    'ls src/ai >/dev/null 2>&1',
    'wc -l src/ai/index.ts > /tmp/count.txt',
    'head -20 src/ai/index.ts | grep createAi | wc -l',
    'find src/ai -name "*.ts"',
    'grep -r useTranslations src',
    'cp src/ai-contract/fake.ts /tmp/fake.ts',
    'rm -rf src/ai-contract/old',
    'echo done > notes.md',
    'pnpm test && pnpm lint',
    "git commit -q -F - <<'EOF'\nfeat: describe the src/ai stub\n\nIt stays in src/ai/index.ts.\nEOF",
  ])('allows %j', (command) => {
    expect(bash(command)).toBe(0);
  });

  it('fails closed on input it cannot parse', () => {
    const result = spawnSync('bash', [GUARD], { input: 'not json', encoding: 'utf8' });
    expect(result.status).toBe(2);
  });

  it('fails closed on a command with unbalanced quotes that names src/ai', () => {
    expect(bash("cat 'src/ai/index.ts")).toBe(2);
  });

  it("allows a command that can't be read but never mentions src", () => {
    expect(bash("echo it's fine")).toBe(0);
  });

  it.each([
    "echo it's > src/ai/index.ts",
    "echo it's > src/core/x.ts",
    "echo it's > SRC/ai/index.ts",
    "echo it's; rm -rf s''rc/ai/index.ts",
    'echo "it; rm -rf s\\rc/ai',
    "echo it's; rm -rf s$''rc/ai",
    'echo $(date; rm -rf s\\\nrc/ai',
  ])('blocks %j: its quotes are unbalanced, and it mentions src', (command) => {
    const result = spawnSync('bash', [GUARD], {
      input: JSON.stringify({ tool_name: 'Bash', tool_input: { command } }),
      encoding: 'utf8',
    });
    expect(result.status).toBe(2);
    expect(result.stderr).toMatch(/can't parse/);
  });
});

describe('guard-src-ai: the gaps of issue 61', () => {
  describe('a heredoc for a program that runs it', () => {
    it.each([
      "bash <<'EOF'\nrm -rf src/ai\nEOF",
      "bash <<'EOF'\ncd src/core\ntouch ../ai/x.ts\nEOF",
      "cat <<'EOF' | bash\nrm -rf src/ai\nEOF",
      'timeout 9 sh -s <<-EOF\n\trm -rf src/ai\n\tEOF',
      'bash <<< "rm -rf src/ai"',
      "python3 <<'EOF'\nopen('src/ai/x.ts', 'w')\nEOF",
      "python3 - <<'EOF'\nfor f in glob('src/*/index.ts'): f.unlink()\nEOF",
      "git apply <<'EOF'\n--- a/src/ai/index.ts\n+++ b/src/ai/index.ts\nEOF",
      'cat <<EOF\n$(rm -rf src/ai)\nEOF',
    ])('blocks %j', (command) => {
      expect(bash(command)).toBe(2);
    });

    it.each([
      "python3 -I - <<'EOF'\nopen('docs/x.md', 'w').write('src/core and src/ai-contract')\nEOF",
      "bash <<'EOF'\nls src/ai-contract\nEOF",
      "cat > notes.md <<'EOF'\nIt stays in src/ai/index.ts.\nEOF",
      "gh pr create --body \"$(cat <<'EOF'\nNothing under src/ai/ changes, it's the maintainer's.\nEOF\n)\"",
    ])('allows %j', (command) => {
      expect(bash(command)).toBe(0);
    });
  });

  describe('globs, variables and other spellings', () => {
    it.each([
      'rm -rf s*/ai',
      'rm -rf */ai',
      'rm -rf sr[c]/ai',
      'rm -rf s?c/ai',
      'rm -rf ${x}c/ai',
      'x=sr; rm -rf ${x}c/ai',
      "rm -rf $'\\x73rc/ai'",
      'rm -rf *',
      'rm -rf */*',
      'rm -rf {docs,src}/ai',
      "bash -c 'rm -rf s*/ai'",
      'for d in core ai; do rm -rf src/$d; done',
      'while read d; do rm -rf src/$d; done < list.txt',
      'rm -rf ${x:-src/ai}',
    ])('blocks %j', (command) => {
      expect(bash(command)).toBe(2);
    });

    it.each([
      'rm -rf docs/* node_modules/*/dist',
      "pnpm exec prettier --write 'src/core/*.ts' src/c*/x.ts",
      "printf 'a%.0s' {1..41} | tee out.txt",
      'for d in core server; do pnpm exec eslint src/$d; done',
      'S=/tmp/x; mv $S/a.md $S/b.md; cp $1/$2 docs/',
      "curl -H 'Accept: */*' https://example.com | tee out.html",
      'case "$1" in *) pnpm test ;; a|*b*) pnpm lint ;; esac',
    ])('allows %j', (command) => {
      expect(bash(command)).toBe(0);
    });
  });

  describe('paths from where the command is by then', () => {
    it.each([
      ['cd src/core && cd ../ai && touch x.ts', '.'],
      ['cd src/core; echo x > ../ai/index.ts', '.'],
      ['echo x > ../ai/index.ts', 'src/core'],
      ['touch ai/x.ts', 'src'],
      ['rm -rf ..', 'src/core'],
      ['touch x.ts', 'src/ai'],
    ])('blocks %j in %s', (command, folder) => {
      expect(bash(command, below(folder))).toBe(2);
    });

    it.each([
      ['touch ../server/x.ts', 'src/core'],
      ['(cd src/core && pnpm test); touch ../ai/x.ts', '.'],
      ['cd ../.. && pnpm test', 'src/ai'],
      // Reading there is fine, which `cd` used to rule out.
      ['cd src/ai && cat index.ts | head -5', '.'],
    ])('allows %j in %s', (command, folder) => {
      expect(bash(command, below(folder))).toBe(0);
    });
  });

  describe('git on the whole working tree', () => {
    it.each([
      'git checkout main -- .',
      'git checkout .',
      'git checkout -f main',
      'git switch --discard-changes main',
      'git restore .',
      'git restore --source=main --staged --worktree :/',
      "git checkout -- '*.ts'",
      'git reset --hard',
      'git reset -q --hard origin/main',
      'git clean -fdx',
      'git rm -rq .',
      'cd docs && git reset --hard',
      'timeout 9 git clean -f',
      `git -C ${process.cwd()} restore .`,
    ])('blocks %j', (command) => {
      expect(bash(command)).toBe(2);
    });

    it.each([
      'git checkout -b m6/x',
      'git switch -c m6/x origin/main',
      'git checkout main',
      'git pull -q && git merge -q --no-edit origin/main',
      'git restore --staged .',
      'git restore docs messages/en.json',
      'git checkout -- docs/media',
      'git clean -ndx',
      'git clean -fdx .next docs',
      'git reset HEAD~1',
      'cd docs && git restore .',
    ])('allows %j', (command) => {
      expect(bash(command)).toBe(0);
    });

    it("allows it in a repository that isn't this one", () => {
      const other = mkdtempSync(join(tmpdir(), 'lupa-guard-'));
      try {
        spawnSync('git', ['init', '-q', other]);
        expect(bash('git reset --hard && git clean -fdx', other)).toBe(0);
        expect(bash(`git -C ${other} restore .`)).toBe(0);
      } finally {
        rmSync(other, { recursive: true });
      }
    });
  });

  // Found with the same probes, and not in the issue.
  it.each(['echo hi # a note\nrm -rf src/ai', 'echo "$(rm -rf src/ai)"', 'echo "`rm -rf src/ai`"'])(
    'blocks %j: neither a comment nor quotes hide a command',
    (command) => {
      expect(bash(command)).toBe(2);
    },
  );
});
