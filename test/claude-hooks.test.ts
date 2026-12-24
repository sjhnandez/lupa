import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir, userInfo } from 'node:os';
import { join, relative } from 'node:path';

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

  // What `/code-review` found in the first version of this parser (pull request 167).
  describe('names that a program fills in', () => {
    it.each([
      'ls docs | xargs -I{} rm -rf src/{}',
      'ls docs | xargs -I% rm -rf src/%',
      'ls docs | xargs --replace=NAME rm -rf src/NAME',
      'find docs -type d -exec rm -rf src/{} \\;',
      "ls docs | xargs -I{} bash -c 'rm -rf src/{}'",
      "pnpm exec prettier --write 'src/**/*.ts'",
      "pnpm exec prettier --write '**/*.ts'",
      "pnpm exec rimraf 'src/{ai,core}'",
      "pnpm exec prettier --write 'docs/**,!src/**'",
      'python3 -c "for p in glob(\'src/{ai,core}/x.ts\'): p.unlink()"',
    ])('blocks %j', (command) => {
      expect(bash(command)).toBe(2);
    });

    it.each([
      'ls docs | xargs -I{} cp docs/{} /tmp',
      'ls docs | xargs cat',
      "find docs -name '*.md' -exec sed -i s/a/b/ {} +",
      "pnpm exec prettier --write '**/*.md' 'src/{core,server}/*.ts'",
    ])('allows %j', (command) => {
      expect(bash(command)).toBe(0);
    });
  });

  describe('every folder that a part may run in', () => {
    it.each([
      // In a pipeline or in the background, cd changes nothing for what follows
      'cd src/core | cat; echo x > src/ai/x.ts',
      'cd src/core && cd docs | cat; touch ../ai/x.ts',
      'cd docs & touch src/ai/x.ts',
      'cd /tmp & git restore .',
      'cd /tmp | cat; git restore .',
      // It may be skipped, or fail
      'false && cd /tmp; git restore .',
      'cd /tmp/no-such-folder-here; git restore .',
      'if [ -d docs ]; then cd /tmp; fi; git restore .',
      'if [ -d docs ]; then cd /tmp; else cd docs; fi; git reset --hard',
      'case $1 in a) cd /tmp ;; esac; git restore .',
      'true || cd /tmp && git restore .',
      // Back again
      'pushd src/ai; pushd /tmp; popd; touch x.ts',
      'cd src/ai; cd /tmp; cd -; touch x.ts',
      'cd /tmp; cd "$OLDPWD"; git restore .',
      'cd src/core && touch $PWD/../ai/x.ts',
      // Round again, and by way of a function
      'for i in 1 2; do touch ai/x.ts; cd src; done',
      'f() { cd src/core; }; f; touch ../ai/x.ts',
      'f() { touch ../ai/x.ts; }; cd src/core; f',
      '{ cd src/core; }; touch ../ai/x.ts',
      // Nobody can tell
      'cd "$X" && git restore .',
      'cd "$X" && git restore ./',
      'cd "$X" && git restore :/',
      'cd "$X" && git restore ../..',
      'cd "$X" && git checkout -- \'*.ts\'',
      'cd "$X" && touch ../ai/x.ts',
      // Scripts use paths from there too
      "cd src/core && python3 -c \"open('../ai/x.ts', 'w')\"",
      "cd src/core && python3 <<'EOF'\nopen('../ai/x.ts', 'w')\nEOF",
    ])('blocks %j', (command) => {
      expect(bash(command)).toBe(2);
    });

    it.each([
      'cd /tmp && git restore .',
      'cd /tmp; git restore .',
      'cd /tmp/no-such-folder-here && git restore .',
      'cd /tmp/no-such-folder-here || exit 1; git restore .',
      'cd docs; git restore .; cd ../e2e && git clean -fd',
      'if cd /tmp; then git restore .; fi',
      '(cd /tmp && git restore .); pnpm test',
      'cd "$X" && git restore docs README.md',
      'cd ~ && git restore .',
      "cd src/core && python3 -c \"open('../server/x.ts', 'w')\"",
    ])('allows %j', (command) => {
      expect(bash(command)).toBe(0);
    });
  });

  describe('git subcommands and options', () => {
    it.each([
      // They write files where they run, or where -o says
      'cd src/ai && git format-patch -1',
      'git archive -o src/ai/x.tar HEAD',
      'git bundle create src/ai/x.bundle HEAD',
      "git -c alias.z='!rm -rf src/ai' z",
      "git -c core.pager='tee src/ai/x.ts' log",
      'git diff --outp src/ai/patch.txt',
      // The value of an option is no path, so these are about the whole tree
      'git clean -fd -e docs',
      'git clean -fd --exclude docs',
      'git clean -fdedocs',
      'git restore -s main .',
      'git reset --har',
      'git reset --merge',
      'git restore --pathspec-from-file=list.txt',
      'git -c clean.requireForce=false clean -d',
      `cd /tmp && git --work-tree=${process.cwd()} --git-dir=${process.cwd()}/.git checkout -- .`,
      `cd /tmp && GIT_WORK_TREE=${process.cwd()} git checkout -- .`,
      'LC_ALL=C git restore .',
      'env LC_ALL=C git reset --hard',
      "x='git reset --hard'; $x",
      'git stash',
      'git stash -u -m wip',
      'git stash push -- .',
      'git sparse-checkout set docs',
      'find . -delete',
      "find . -name '*.log' -exec rm {} +",
      'cd docs && find .. -delete',
    ])('blocks %j', (command) => {
      expect(bash(command)).toBe(2);
    });

    it.each([
      'git clean -fd -e docs .next',
      'git restore -s main docs',
      'git reset --soft HEAD~1',
      'git stash push -u -m wip docs',
      'git stash list && git stash pop',
      'LC_ALL=C git log --oneline -- src/ai',
      "git commit -qm 'docs: what src/ai does'",
      'git format-patch -1 -o /tmp/patches',
      'find docs -name "*.log" -delete',
      "find . -name '*.md' -exec grep -l plan {} +",
    ])('allows %j', (command) => {
      expect(bash(command)).toBe(0);
    });
  });

  describe('what bash reads and a simpler reader gets wrong', () => {
    it.each([
      'echo $(case x in x) echo hi;; esac); rm -rf src/ai',
      'echo $(case x in (x) echo hi;; esac; rm -rf src/ai)',
      '((x = 1 << 2))\nrm -rf src/ai',
      'for ((i = 0; i < 1 << 2; i++)); do rm -rf src/ai; done',
      'echo $((1 << 2)) $((1 + $(rm -rf src/ai; echo 1)))',
      'echo $((cd docs); rm -rf src/ai)',
      'x=a}b; echo ${x//\\}/c}; rm -rf src/ai',
      'echo "${x//\\}/\\"}"; rm -rf src/ai',
      'x=src; x+=/ai; rm -rf $x',
      'a=(docs src/ai); rm -rf "${a[@]}"',
      'diff <(rm -rf src/ai) <(ls)',
      'rm -rf src/!(core)',
      "echo 'rm -rf src/ai' | bash",
      "echo 'cd src/core; touch ../ai/x.ts' | bash",
      "eval 'cd src/core'; touch ../ai/x.ts",
      "bash -lc -- 'rm -rf src/ai'",
      '[[ -f x ]] && rm -rf src/ai',
      'while :; do rm -rf src/ai; done',
    ])('blocks %j', (command) => {
      expect(bash(command)).toBe(2);
    });

    it.each([
      'x=$(case "$1" in a) echo b;; *) echo c;; esac); echo "$x" > out.txt',
      '((x = 1 << 2)); echo $x > out.txt',
      'for ((i = 0; i < 3; i++)); do echo $i >> out.txt; done',
      'x=a}b; echo "${x//\\}/c}" > out.txt',
      'files=(docs/a.md docs/b.md); pnpm exec prettier --write "${files[@]}"',
      '[[ $a < $b && $c =~ ^(x|y)$ ]] && pnpm test',
      'if [[ -f src/ai/index.ts ]]; then cat src/ai/index.ts; fi',
      'for f in src/ai/*.ts; do head -5 "$f"; done',
      'log() { echo "$1" >> out.txt; }; log hi && log there',
      'pnpm test 2>&1 | tee >(grep -c fail > /tmp/count) | tail -5',
      'until pnpm test; do sleep 1; done &',
    ])('allows %j', (command) => {
      expect(bash(command)).toBe(0);
    });
  });

  // What the second review found, and commands like them.
  describe('commands that hide behind others', () => {
    it.each([
      // Text that can't be read, about a whole folder
      "git reset --hard\necho it's done",
      "find . -delete; echo it's done",
      'git reset --hard; echo }',
      // Wrappers and builtins
      "timeout 60 find . -name '*.log' -delete",
      'env find . -delete',
      'builtin cd src/core; touch ../ai/x.ts',
      'command cd src/core && touch ../ai/x.ts',
      'command -p rm -rf src/ai',
      "trap 'git checkout -- .' EXIT; pnpm test",
      "trap 'rm -rf ../ai' EXIT; cd src/core",
      "flock /tmp/l -c 'git reset --hard'",
      "watch 'git stash'",
      'coproc git reset --hard',
      // Text for a shell or another program
      "echo -n 'git reset --hard' | bash",
      "echo -e 'cd src/core\\ntouch ../ai/x.ts' | bash",
      "printf '%s\\n' 'git reset --hard' | sh",
      "{ cd src/core; bash; } <<'EOF'\ntouch ../ai/x.ts\nEOF",
      'bash -c "$(cat <<\'EOF\'\nrm -rf src/ai\nEOF\n)"',
      "python3 -c \"$(cat <<'EOF'\nopen('src/ai/x.ts', 'w')\nEOF\n)\"",
      's=$(cat <<\'EOF\'\nrm -rf src/ai\nEOF\n); bash -c "$s"',
      'bash <(echo git reset --hard)',
      'source <(echo cd src/core); touch ../ai/x.ts',
      'eval "$(echo git reset --hard)"',
    ])('blocks %j', (command) => {
      expect(bash(command)).toBe(2);
    });

    it.each([
      "echo it's fine } && ls",
      "trap 'rm -rf /tmp/x' EXIT; pnpm test",
      "timeout 60 find docs -name '*.log' -delete",
      'command -v git && command git status',
      'python3 -c "$(cat <<\'EOF\'\nprint(1)\nEOF\n)"',
      'gh issue create --title x --body "$(cat <<\'EOF\'\nAbout src/ai/ and git reset --hard.\nEOF\n)"',
      `curl -d '[${Array(12).fill('{"a":1,"b":2}').join(',')}]' https://example.com/a`,
    ])('allows %j', (command) => {
      expect(bash(command)).toBe(0);
    });
  });

  describe('variables, as bash fills them in', () => {
    it.each([
      'F="--hard origin/main"; git reset $F',
      "x='reset --hard'; git $x",
      'for d in /tmp .; do git -C $d reset --hard; done',
      'for c in status stash; do git $c; done',
      'git $X reset --hard',
      'echo reset --hard | xargs git',
      'g() { git "$@"; }; g reset --hard',
      'g() { c=$1; shift; git $c "$@"; }; g reset --hard',
      'bash -c \'git "$@"\' _ reset --hard',
      'set -- reset --hard; git "$@"',
      'export GIT_WORK_TREE=$PWD; cd /tmp; git checkout -- .',
      'touch "$X/../ai/x.ts"',
      'git checkout -- $(git diff --name-only)',
      'git ls-files -m | xargs git checkout --',
      'git restore "$FILES"',
    ])('blocks %j', (command) => {
      expect(bash(command)).toBe(2);
    });

    it.each([
      'git checkout "$BRANCH"',
      'git checkout -b "m6/$NAME" && git push -u origin "$BRANCH"',
      'F="--short"; git status $F',
      'for d in docs e2e; do git restore $d; done',
      'lint() { pnpm exec eslint "src/$1"; }; lint core; lint server',
      'n=0; while [ $n -lt 9 ]; do n+=1; git status; done; git restore docs',
      'git add $FILES && git commit -qm "$MESSAGE"',
    ])('allows %j', (command) => {
      expect(bash(command)).toBe(0);
    });
  });

  // What the third review found, and commands like them.
  describe('values that are put together', () => {
    it.each([
      'cmd=(git reset --hard); "${cmd[@]}"',
      'args=(reset --hard); git "${args[@]}"',
      'args=(reset); args+=(--hard); git ${args[*]}',
      'a=(\'docs x\' src/ai); rm -rf "${a[1]}"',
      "printf 'git %s --hard\\n' reset | bash",
      "printf '%s %s\\n' git stash | bash",
      'run() { bash -c "$*"; }; run git reset --hard',
      "x='s*'; rm -rf $x",
      'rm -rf src/{a..c}i',
      'git "$1" --hard',
      'git $CMD .',
      'GIT=$(command -v git); $GIT reset --hard',
      "env -S 'git reset --hard'",
      'pnpm exec git reset --hard',
      "bash --rcfile /dev/null -c 'git reset --hard'",
      'git ls-files -m | timeout 60 xargs git checkout --',
      'git ls-files -m | /usr/bin/xargs git checkout --',
    ])('blocks %j', (command) => {
      expect(bash(command)).toBe(2);
    });

    it.each([
      'cmd=(git status --short); "${cmd[@]}"',
      'files=(\'docs/a b.md\' docs/c.md); git restore "${files[@]}"',
      "printf '%s\\n' docs e2e | xargs ls",
      "printf 'a%.0s' {1..400} > out.txt",
      'touch docs/{1..3}.md docs/{a..c}.md',
      'x=$(command -v node); $x --version',
      'for ((i = 0; i < 3; i++)); do git status; done; git restore docs',
    ])('allows %j', (command) => {
      expect(bash(command)).toBe(0);
    });
  });

  describe('settings that git may not see', () => {
    it.each([
      'GIT_WORK_TREE=/tmp/x; git reset --hard',
      'WORK_TREE=/tmp/x git reset --hard',
      '[ -n "$CI" ] && export GIT_WORK_TREE=/tmp/x; git reset --hard',
    ])('blocks %j', (command) => {
      expect(bash(command)).toBe(2);
    });
  });

  describe('a folder with src/ai/ in it, as a whole', () => {
    const here = process.cwd();

    it.each([
      'rm -rf "$PWD"',
      'cd docs && rm -rf ../',
      `mv ${here} /tmp/elsewhere`,
      `cd / && rm -rf ${here.slice(1)}`,
      'timeout 9 rm -rf .',
      'rsync -a --delete /tmp/x/ ./',
      'pnpm exec rimraf .',
      'find -L -type f -delete',
      `find ${join(here, '..')} -delete`,
      'cd "$D" && rm -rf ai',
    ])('blocks %j', (command) => {
      expect(bash(command)).toBe(2);
    });

    it.each([
      'rm -rf .next coverage docs/old',
      'mv docs/a.md .',
      'rsync -a docs/ ./',
      'rsync -a --delete ./ /tmp/copy/',
      'rm -rf /tmp/lupa-copy',
    ])('allows %j', (command) => {
      expect(bash(command)).toBe(0);
    });
  });

  describe('paths that git reads its own way', () => {
    it.each(["git restore ':!docs'", "git checkout -- ':(exclude)docs'", "git clean -fd ':^docs'"])(
      'blocks %j: with only exclusions, it is about everything else',
      (command) => {
        expect(bash(command)).toBe(2);
      },
    );

    it.each([
      'git diff --output=src/ai/x --output-indicator-new=+',
      'git stash -- .',
      'git stash push -m wip -- .',
      'git -C src/core mv ../ai ../old',
      'git -C src/core log --output=../ai/x.ts',
      'rm -rf src/[[:lower:]]*',
      'rm -rf src/[[:alpha:]]i',
      'rm -rf src/[!b]i',
    ])('blocks %j', (command) => {
      expect(bash(command)).toBe(2);
    });

    it('knows the files that are in src/ai/', () => {
      const other = mkdtempSync(join(tmpdir(), 'lupa-guard-'));
      try {
        spawnSync('git', ['init', '-q', other]);
        mkdirSync(join(other, 'src/ai/prompts'), { recursive: true });
        expect(bash("git checkout -- '*.md'", other)).toBe(0);
        writeFileSync(join(other, 'src/ai/prompts/parse.md'), '');
        expect(bash("git checkout -- '*.md'", other)).toBe(2);
        expect(bash("pnpm exec prettier --write '**/*.md'", other)).toBe(2);
        expect(bash("git checkout -- 'docs/*.md'", other)).toBe(0);
      } finally {
        rmSync(other, { recursive: true });
      }
    });
  });

  // What the fourth review found, and commands like them.
  describe('the rest of what the reviews found', () => {
    const here = process.cwd();

    it.each([
      // Valid bash that wasn't read
      'for ((;;)) { :; }; rm -rf .',
      'env MSG="it\'s fine" true; mv . /tmp/x',
      'coproc NAME { git reset --hard; }',
      // Text that can't be read
      "rm -rf .\necho it's done",
      "touch ../ai/x.ts\necho it's done",
      // Options of mv and rsync
      'mv -t /tmp/old $PWD',
      'mv --target-directory=/tmp/old .',
      'rsync -a --delete /tmp/empty/ . --exclude node_modules',
      'rsync -a --delete /tmp/empty/ . -e ssh',
      // Jumps
      `cd /tmp && while true; do cd ${here}; if x; then break; fi; cd /tmp; done; git reset --hard`,
      `f() { cd ${here}; if x; then return; fi; cd /tmp; }; cd /tmp; f; git reset --hard`,
      // Folders and values from elsewhere
      'cd "$(git rev-parse --show-toplevel)" && rm -rf .',
      'rm -rf "$(pwd)"',
      'cd "$X" && rm -rf ./*',
      '[ -n "$1" ] && P=docs; git stash push $P',
      'run() { "${@}"; }; run git reset --hard',
      'run() { shift; "${@:2}"; }; run a b git reset --hard',
      'cmd=(x git reset --hard); "${cmd[@]:1}"',
      'cd /tmp && cd ~- && git reset --hard',
      `rm -rf ~${userInfo().username}/${relative(homedir(), here)}`,
      // Lists
      'grep -rl foo . | xargs sed -i s/a/b/',
      "find . -name '*.ts' | xargs sed -i s/a/b/",
      'git ls-files | xargs rm',
      'git diff --name-only | xargs sed -i s/a/b/',
      'git diff --name-only origin/main | xargs sed -i s/a/b/',
      "git diff --name-only -- ':!docs' | xargs sed -i s/a/b/",
      'git diff --name-only "$X" | xargs sed -i s/a/b/',
      // Variables of a shell of its own, and a shift that may be skipped
      '(P=docs); git clean -fd $P',
      'echo x | P=docs; git clean -fd $P',
      'P=docs & git clean -fd $P',
      'f() { [ "$1" = -q ] && shift; git "$@"; }; f reset --hard',
      'f() { if [ "$1" = -q ]; then shift; fi; git "$@"; }; f reset --hard',
      'set -- .; [ -n "$X" ] && set -- docs; git clean -fd "$@"',
      'git ls-files | while read -r f; do sed -i s/a/b/ "$f"; done',
      // Git
      'git clean -id',
      'git sparse-checkout init --cone',
      `git worktree remove --force ${here}`,
    ])('blocks %j', (command) => {
      expect(bash(command)).toBe(2);
    });

    it('blocks a folder above the project wherever the call runs', () => {
      expect(bash(`rm -rf ${join(here, '..')}`, '/tmp')).toBe(2);
      expect(bash(`find ${join(here, '..')} -delete`, '/tmp')).toBe(2);
    });

    it.each([
      'env MSG="it\'s fine" pnpm test',
      'for ((i = 0; i < 3; i++)) { echo $i; }; pnpm test',
      // A star is only about the part it is in
      'wc -l *; pnpm test',
      'git add * && pnpm check',
      'for f in *; do echo $f; done; pnpm test',
      'cd "$(mktemp -d)" && git init && git checkout -- \'*.txt\'',
      'cd "$X" && cat src/**/*.md',
      'cd "$(git rev-parse --show-toplevel)" && git restore docs',
      'for d in docs e2e; do cd $d || continue; git restore .; cd ..; done',
      "git ls-files '*.md' | xargs sed -i s/a/b/",
      'git diff --name-only -- docs | xargs pnpm exec prettier --write',
      "git diff --name-only origin/main -- 'docs/*.md' | xargs sed -i s/a/b/",
      'git diff --name-only origin/main docs | xargs pnpm exec prettier --write',
      'git ls-files | xargs wc -l | tail -1',
      "grep -rl --include='*.md' foo . | xargs sed -i s/a/b/",
      'git worktree remove ../old',
    ])('allows %j', (command) => {
      expect(bash(command)).toBe(0);
    });
  });

  it('blocks a command that takes too long to follow, before the hook itself is stopped', () => {
    const loops = 'for i in 1 2; do cd x$i; a+=$i; '.repeat(14) + 'true; ' + 'done; '.repeat(14);
    const input = JSON.stringify({
      tool_name: 'Bash',
      tool_input: { command: loops },
      cwd: '/tmp',
    });
    const result = spawnSync('bash', [GUARD], { input, encoding: 'utf8' });
    expect(result.status).toBe(2);
    expect(result.stderr).toMatch(/too many commands|took more than/);
  }, 30_000);

  it('blocks when its own code is broken, since only exit code 2 stops a call', () => {
    const copy = mkdtempSync(join(tmpdir(), 'lupa-guard-'));
    try {
      cpSync(GUARD, join(copy, 'guard-src-ai.sh'));
      cpSync('.claude/hooks/guard-src-ai.py', join(copy, 'guard-src-ai.py'));
      const input = JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'pnpm test' } });
      const run = () => spawnSync('bash', [join(copy, 'guard-src-ai.sh')], { input }).status;
      expect(run()).toBe(2); // shell.py is missing
      cpSync('.claude/hooks/shell.py', join(copy, 'shell.py'));
      expect(run()).toBe(0);
    } finally {
      rmSync(copy, { recursive: true });
    }
  });

  // Found with the same probes, and not in the issue.
  it.each(['echo hi # a note\nrm -rf src/ai', 'echo "$(rm -rf src/ai)"', 'echo "`rm -rf src/ai`"'])(
    'blocks %j: neither a comment nor quotes hide a command',
    (command) => {
      expect(bash(command)).toBe(2);
    },
  );
});
