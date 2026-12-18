import { describe, expect, it } from 'vitest';

import {
  followUps,
  hotspots,
  isAutomated,
  isFix,
  isTest,
  logRange,
  parseLog,
  report,
  reverts,
  type Commit,
} from './retro-lib';

const commit = (
  hash: string,
  date: string,
  files: string[],
  subject = `fix: ${hash}`,
  author = 'The maintainer',
): Commit => ({ hash: hash.padEnd(40, '0'), date, author, subject, files });

describe('logRange', () => {
  it('starts a date at midnight, which git would otherwise take at the current time of day', () => {
    expect(logRange('2026-12-14')).toEqual(['--since=2026-12-14 00:00:00', 'HEAD']);
  });

  it('takes anything else as a ref, and defaults to the last 7 days', () => {
    expect(logRange('v0.9.0')).toEqual(['v0.9.0..HEAD']);
    expect(logRange(undefined)).toEqual(['--since=7 days ago', 'HEAD']);
  });
});

describe('parseLog', () => {
  it('reads the format the script asks git for, files and all', () => {
    const output = [
      '\x1eaaaa\x1f2026-12-16T10:00:00+00:00\x1fThe maintainer\x1ffeat(core): a thing (#70)',
      '',
      'src/core/a.ts',
      'src/core/a.test.ts',
      '\x1ebbbb\x1f2026-12-16T11:00:00+00:00\x1fdependabot[bot]\x1fchore(deps): bump x',
      '',
      'package.json',
      '',
    ].join('\n');
    expect(parseLog(output)).toEqual([
      {
        hash: 'aaaa',
        date: '2026-12-16T10:00:00+00:00',
        author: 'The maintainer',
        subject: 'feat(core): a thing (#70)',
        files: ['src/core/a.ts', 'src/core/a.test.ts'],
      },
      {
        hash: 'bbbb',
        date: '2026-12-16T11:00:00+00:00',
        author: 'dependabot[bot]',
        subject: 'chore(deps): bump x',
        files: ['package.json'],
      },
    ]);
  });

  it('reads nothing as no commits', () => {
    expect(parseLog('')).toEqual([]);
  });
});

describe('isAutomated', () => {
  it.each([
    ['chore(main): release 0.16.0 (#99)', 'The maintainer', true],
    ['chore(deps): Bump @types/node from 24.19.5 to 26.6.12', 'The maintainer', true],
    ['build(deps-dev): bump vitest', 'The maintainer', true],
    ['fix: anything', 'github-actions[bot]', true],
    ['chore(claude): /check tests the shared assumption', 'The maintainer', false],
    ['feat(main): a feature that mentions release 2', 'The maintainer', false],
  ])('%s by %s: %s', (subject, author, automated) => {
    expect(isAutomated(commit('a', '2026-12-16T10:00:00Z', [], subject, author))).toBe(automated);
  });
});

describe('isTest', () => {
  it.each([
    ['src/core/compile.test.ts', true],
    ['src/core/compile.int.test.ts', true],
    ['src/components/explorer/explorer.stories.tsx', true],
    ['test/contract/ai.contract.ts', true],
    ['e2e/journeys.spec.ts', true],
    ['src/core/compile.ts', false],
    ['docs/testing.md', false],
  ])('%s: %s', (file, test) => {
    expect(isTest(file)).toBe(test);
  });
});

describe('hotspots', () => {
  const touching = (file: string, n: number) =>
    Array.from({ length: n }, (_, i) =>
      commit(`${file}${String(i)}`, '2026-12-10T00:00:00Z', [file]),
    );

  it('lists files in at least five commits, most first, tests marked', () => {
    const commits = [
      ...touching('src/core/a.ts', 6),
      ...touching('src/core/a.test.ts', 5),
      ...touching('src/core/b.ts', 4),
    ];
    expect(hotspots(commits)).toEqual([
      { file: 'src/core/a.ts', commits: 6, kind: 'code' },
      { file: 'src/core/a.test.ts', commits: 5, kind: 'test' },
    ]);
  });

  it('counts a commit once however often it names a file, and leaves out bookkeeping', () => {
    const files = ['src/x.ts', 'src/x.ts', 'CHANGELOG.md', 'e2e/visual/baselines/desktop/a.png'];
    const twice = Array.from({ length: 5 }, (_, i) =>
      commit(`c${String(i)}`, '2026-12-10T00:00:00Z', files),
    );
    expect(hotspots(twice)).toEqual([{ file: 'src/x.ts', commits: 5, kind: 'code' }]);
    expect(hotspots(twice.slice(1))).toEqual([]);
  });

  it('marks docs apart from code', () => {
    expect(hotspots(touching('docs/adr/0007-url-state-and-i18n.md', 5))).toEqual([
      { file: 'docs/adr/0007-url-state-and-i18n.md', commits: 5, kind: 'docs' },
    ]);
  });
});

describe('isFix', () => {
  it.each([
    ['fix: keep the index timestamp (#57)', true],
    ['fix(claude): a guard (#60)', true],
    ['fix(core)!: a breaking fix', true],
    ['feat: fix the world', false],
    ['test(core): fix a test', false],
    ['fixup! feat: x', false],
  ])('%s: %s', (subject, fix) => {
    expect(isFix(commit('a', '2026-12-10T00:00:00Z', [], subject))).toBe(fix);
  });
});

describe('followUps', () => {
  const feat = (hash: string, date: string, files: string[]) =>
    commit(hash, date, files, `feat: ${hash}`);

  it('pairs a commit with a later fix to the same file within 48 hours', () => {
    const first = feat('a', '2026-12-10T00:00:00Z', ['src/x.ts', 'src/y.ts']);
    const then = commit('b', '2026-12-11T12:30:00Z', ['src/y.ts', 'src/z.ts']);
    expect(followUps([then, first])).toEqual([{ first, then, files: ['src/y.ts'], hours: 36.5 }]);
  });

  it('counts only fixes: every change touches the files of the ones before it', () => {
    const first = feat('a', '2026-12-10T00:00:00Z', ['src/x.ts']);
    expect(followUps([first, feat('b', '2026-12-10T02:00:00Z', ['src/x.ts'])])).toEqual([]);
  });

  it('stops at 48 hours, and ignores other files, docs and bookkeeping', () => {
    const commits = [
      feat('a', '2026-12-10T00:00:00Z', ['src/x.ts', 'CLAUDE.md', 'CHANGELOG.md']),
      commit('b', '2026-12-10T01:00:00Z', ['src/other.ts', 'CLAUDE.md', 'CHANGELOG.md']),
      commit('c', '2026-12-12T00:00:00Z', ['src/x.ts']),
    ];
    expect(followUps(commits)).toEqual([]);
  });

  it('counts a fix just inside the window, and pairs it with every commit it follows', () => {
    const a = feat('a', '2026-12-10T00:00:00Z', ['src/x.ts']);
    const b = feat('b', '2026-12-11T00:00:00Z', ['src/x.ts']);
    const fix = commit('c', '2026-12-11T23:59:00Z', ['src/x.ts']);
    expect(followUps([a, b, fix]).map((p) => [p.first.hash[0], p.hours])).toEqual([
      ['a', 48],
      ['b', 24],
    ]);
  });
});

describe('reverts', () => {
  it("finds git revert's subjects and Conventional reverts", () => {
    const commits = [
      commit('a', '2026-12-10T00:00:00Z', [], 'Revert "feat: a thing (#70)"'),
      commit('b', '2026-12-10T00:00:00Z', [], 'revert: drop the thing'),
      commit('c', '2026-12-10T00:00:00Z', [], 'revert(core)!: drop the thing'),
      commit('d', '2026-12-10T00:00:00Z', [], 'fix: revert the order of the tabs'),
    ];
    expect(reverts(commits).map((c) => c.hash[0])).toEqual(['a', 'b', 'c']);
  });
});

describe('report', () => {
  it('says so when there is nothing to look at, and counts what it left out', () => {
    const release = commit(
      'r',
      '2026-12-16T00:00:00Z',
      ['CHANGELOG.md'],
      'chore(main): release 1.0.0',
    );
    expect(report([release], 'v0.16.0')).toBe(
      [
        '# Where to look for unlogged mistakes, since v0.16.0',
        '',
        '0 commits, leaving out 1 from release-please and Dependabot. These are clues, not verdicts: read each, and log what was a mistake with `/ai-log`.',
        '',
        '## Changed in 5 commits or more',
        '',
        '- None.',
        '',
        '## Fixes to code or tests changed in the 48 hours before',
        '',
        '- None.',
        '',
        '## Reverts',
        '',
        '- None.',
        '',
      ].join('\n'),
    );
  });

  it('lists a follow-up with both commits and the files they share', () => {
    const commits = [
      commit('aaaaaaa', '2026-12-10T00:00:00Z', ['src/x.ts'], 'feat: x (#1)'),
      commit('bbbbbbb', '2026-12-10T06:00:00Z', ['src/x.ts'], 'fix: x again (#2)'),
    ];
    expect(report(commits, 'the last 7 days')).toContain(
      '- bbbbbbb fix: x again (#2), 6 h after aaaaaaa feat: x (#1): src/x.ts',
    );
  });
});
