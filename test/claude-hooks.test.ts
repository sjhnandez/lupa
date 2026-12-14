import { spawnSync } from 'node:child_process';

import { describe, expect, it } from 'vitest';

// The guard that keeps the build session out of src/ai/ (plan 11.5, 11.7). Exit code 2 blocks.
const GUARD = '.claude/hooks/guard-src-ai.sh';

function guard(toolName: string, toolInput: Record<string, string>): number | null {
  const input = JSON.stringify({ tool_name: toolName, tool_input: toolInput });
  return spawnSync('bash', [GUARD], { input, encoding: 'utf8' }).status;
}

const bash = (command: string) => guard('Bash', { command });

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

  // $'it\'s' is valid bash that shlex can't split.
  it.each(["printf '%s\\n' $'it\\'s fine'", "git commit -m $'fix: it\\'s done' && pnpm test"])(
    'allows %j: shlex cannot split it, but it never mentions src',
    (command) => {
      expect(bash(command)).toBe(0);
    },
  );

  it.each([
    "printf '%s\\n' $'it\\'s' > src/ai/index.ts",
    "printf '%s\\n' $'it\\'s' > src/core/x.ts",
    "printf '%s\\n' $'it\\'s' > SRC/ai/index.ts",
    "printf '%s\\n' $'it\\'s' > s''rc/ai/index.ts",
    "printf '%s\\n' $'it\\'s' > \"s\"rc/ai/index.ts",
    "echo $'it\\'s'; rm -rf s\\rc/ai",
    "echo $'it\\'s'; rm -rf s$''rc/ai",
    "echo $'it\\'s'; rm -rf s\\\nrc/ai",
  ])('blocks %j: shlex cannot split it, and it mentions src', (command) => {
    const result = spawnSync('bash', [GUARD], {
      input: JSON.stringify({ tool_name: 'Bash', tool_input: { command } }),
      encoding: 'utf8',
    });
    expect(result.status).toBe(2);
    expect(result.stderr).toMatch(/can't parse/);
  });
});
