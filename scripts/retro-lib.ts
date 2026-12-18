/**
 * Helpers for scripts/retro.ts, apart so they can be tested: where to look for AI-log entries
 * nobody wrote. Everything here is a clue for a person to read, not a verdict. A file changed
 * often may just be central, and a quick follow-up may have been planned.
 */

export type Commit = {
  hash: string;
  /** When it landed on the branch (committer date, ISO 8601): squash merges keep the PR's. */
  date: string;
  author: string;
  subject: string;
  files: string[];
};

/**
 * What to pass `git log` for `--since`: a date from its first second (git reads a bare date as
 * that day at the current time of day, which would leave out the morning), a ref up to HEAD, or
 * the last 7 days.
 */
export function logRange(since: string | undefined): string[] {
  if (since === undefined) return ['--since=7 days ago', 'HEAD'];
  if (/^\d{4}-\d{2}-\d{2}$/.test(since)) return [`--since=${since} 00:00:00`, 'HEAD'];
  return [`${since}..HEAD`];
}

/** `git log` with this format and `--name-only` gives what `parseLog` reads. */
export const LOG_FORMAT = '%x1e%H%x1f%cI%x1f%an%x1f%s';

export function parseLog(output: string): Commit[] {
  return output
    .split('\x1e')
    .filter((chunk) => chunk.trim() !== '')
    .map((chunk) => {
      const [header = '', ...lines] = chunk.split('\n');
      const [hash = '', date = '', author = '', subject = ''] = header.split('\x1f');
      return { hash, date, author, subject, files: lines.filter((line) => line.trim() !== '') };
    });
}

/** Release-please's release pull requests and Dependabot's updates: no one's mistakes. */
export function isAutomated({ author, subject }: Commit): boolean {
  return (
    author.endsWith('[bot]') ||
    /^chore\(main\): release /.test(subject) ||
    /^\w+\(deps(-dev)?\):/.test(subject)
  );
}

/** Files every change touches, and screenshots that are regenerated, which would bury the rest. */
const BOOKKEEPING = new Set([
  'CHANGELOG.md',
  '.release-please-manifest.json',
  'package.json',
  'pnpm-lock.yaml',
  'docs/ai-log.md',
]);
const isBookkeeping = (file: string) =>
  BOOKKEEPING.has(file) || file.startsWith('e2e/visual/baselines/');

/** Docs change with every pull request (rule 4), so a quick second change to one says little. */
const isDocs = (file: string) => file.endsWith('.md');

export const isTest = (file: string): boolean =>
  /\.(test|int\.test|spec|contract)\.tsx?$|\.stories\.tsx$/.test(file) ||
  /^(e2e|test)\//.test(file);

export type Hotspot = { file: string; commits: number; kind: 'code' | 'test' | 'docs' };

/** Files changed in at least `min` commits, most first, then by name. */
export function hotspots(commits: readonly Commit[], min = 5): Hotspot[] {
  const counts = new Map<string, number>();
  for (const commit of commits) {
    for (const file of new Set(commit.files)) {
      if (!isBookkeeping(file)) counts.set(file, (counts.get(file) ?? 0) + 1);
    }
  }
  return [...counts]
    .filter(([, count]) => count >= min)
    .map(([file, count]) => ({
      file,
      commits: count,
      kind: isTest(file) ? ('test' as const) : isDocs(file) ? ('docs' as const) : ('code' as const),
    }))
    .sort((a, b) => b.commits - a.commits || (a.file < b.file ? -1 : 1));
}

export type FollowUp = { first: Commit; then: Commit; files: string[]; hours: number };

const HOUR = 3_600_000;

/** A Conventional Commit of type `fix`: what a correction is called here. */
export const isFix = ({ subject }: Commit): boolean => /^fix(\(.+\))?!?:/.test(subject);

/**
 * Fixes to code or tests that another commit had changed less than `hours` before: the first
 * change may have been wrong. Every pull request touches the files of the ones before it, so
 * only fixes count, and docs are left out.
 */
export function followUps(commits: readonly Commit[], hours = 48): FollowUp[] {
  const byTime = commits.toSorted((a, b) => Date.parse(a.date) - Date.parse(b.date));
  const pairs: FollowUp[] = [];
  for (const [i, first] of byTime.entries()) {
    const at = Date.parse(first.date);
    const own = new Set(first.files.filter((file) => !isBookkeeping(file) && !isDocs(file)));
    for (const then of byTime.slice(i + 1)) {
      const gap = (Date.parse(then.date) - at) / HOUR;
      if (gap >= hours) break;
      if (!isFix(then)) continue;
      const files = then.files.filter((file) => own.has(file));
      if (files.length > 0) pairs.push({ first, then, files, hours: Math.round(gap * 10) / 10 });
    }
  }
  return pairs.sort((a, b) => Date.parse(a.then.date) - Date.parse(b.then.date));
}

/** Commits that say they undo another: `git revert`'s subject, or a Conventional `revert:`. */
export const reverts = (commits: readonly Commit[]): Commit[] =>
  commits.filter(({ subject }) => /^Revert "|^revert(\(.+\))?!?:/.test(subject));

const short = (commit: Commit) => `${commit.hash.slice(0, 7)} ${commit.subject}`;

/** The report, in Markdown. */
export function report(commits: readonly Commit[], since: string): string {
  const own = commits.filter((commit) => !isAutomated(commit));
  const spots = hotspots(own);
  const pairs = followUps(own);
  const undone = reverts(own);
  const list = (lines: string[], none: string) => (lines.length > 0 ? lines : [none]);
  return [
    `# Where to look for unlogged mistakes, since ${since}`,
    '',
    `${String(own.length)} commits, leaving out ${String(commits.length - own.length)} from release-please and Dependabot. These are clues, not verdicts: read each, and log what was a mistake with \`/ai-log\`.`,
    '',
    '## Changed in 5 commits or more',
    '',
    ...list(
      spots.map(
        (s) =>
          `- ${s.file}: ${String(s.commits)} commits${s.kind === 'code' ? '' : ` (${s.kind})`}`,
      ),
      '- None.',
    ),
    '',
    '## Fixes to code or tests changed in the 48 hours before',
    '',
    ...list(
      pairs.map(
        (p) =>
          `- ${short(p.then)}, ${String(p.hours)} h after ${short(p.first)}: ${p.files.join(', ')}`,
      ),
      '- None.',
    ),
    '',
    '## Reverts',
    '',
    ...list(
      undone.map((c) => `- ${short(c)}`),
      '- None.',
    ),
    '',
  ].join('\n');
}
