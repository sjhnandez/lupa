import { spawnSync } from 'node:child_process';

import { describe, expect, it } from 'vitest';

// The guard that keeps the build session out of src/ai/ (plan 11.5, 11.7). Exit code 2 blocks.
const GUARD = '.claude/hooks/guard-src-ai.sh';

function guard(toolName: string, toolInput: Record<string, string>): number | null {
  const input = JSON.stringify({ tool_name: toolName, tool_input: toolInput });
  return spawnSync('bash', [GUARD], { input, encoding: 'utf8' }).status;
}

const bash = (command: string) => guard('Bash', { command });

describe('guard-src-ai.sh', () => {
  it.each(['Edit', 'Write', 'MultiEdit'])('blocks %s under src/ai/', (tool) => {
    expect(guard(tool, { file_path: '/home/x/lupa/src/ai/index.ts' })).toBe(2);
    expect(guard(tool, { file_path: 'src/ai/prompts/parse.ts' })).toBe(2);
  });

  it('blocks notebooks under src/ai/', () => {
    expect(guard('NotebookEdit', { notebook_path: 'src/ai/scratch.ipynb' })).toBe(2);
  });

  it('allows file tools everywhere else, including src/ai-contract/', () => {
    expect(guard('Edit', { file_path: '/home/x/lupa/src/ai-contract/fake.ts' })).toBe(0);
    expect(guard('Write', { file_path: 'src/core/spec.ts' })).toBe(0);
    expect(guard('Write', { file_path: 'docs/ai-contract.md' })).toBe(0);
  });

  it.each([
    "echo 'x' > src/ai/index.ts",
    'printf x >>src/ai/index.ts',
    'cat notes.md | tee src/ai/notes.md',
    'tee -a src/ai/index.ts < notes.md',
    "sed -i 's/a/b/' src/ai/index.ts",
    "perl -pi -e 's/a/b/' src/ai/index.ts",
    'mv src/ai/index.ts src/ai/old.ts',
    'cp template.ts src/ai/index.ts',
    'rm -rf src/ai',
    'touch src/ai/new.ts',
    'mkdir -p src/ai/prompts',
    'dd if=/dev/zero of=src/ai/index.ts count=1',
    'git checkout main -- src/ai/index.ts',
    'git restore src/ai',
    'cd /tmp && rm "src/ai/index.ts"',
  ])('blocks a shell write: %s', (command) => {
    expect(bash(command)).toBe(2);
  });

  it.each([
    'cat src/ai/index.ts',
    'grep -rn createAi src/ai/',
    'git diff main -- src/ai',
    'git log --format=%B -- src/ai/',
    'ls src/ai 2>&1',
    'wc -l src/ai/index.ts > /tmp/count.txt',
    "sed -n '1,20p' src/ai/index.ts",
    'cp src/ai-contract/fake.ts /tmp/fake.ts',
    'rm -rf src/ai-contract/old',
    'echo done > notes.md',
  ])('allows a shell command that only reads src/ai/ or writes elsewhere: %s', (command) => {
    expect(bash(command)).toBe(0);
  });

  it('fails closed when the tool call is not valid JSON', () => {
    const result = spawnSync('bash', [GUARD], { input: 'not json', encoding: 'utf8' });
    expect(result.status).toBe(2);
  });
});
