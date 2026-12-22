/**
 * The authorship check (plan 11.7, ADR 0010). It fails when:
 *  - a pull request that touches src/ai/ contains any commit with a Co-Authored-By: Claude trailer;
 *  - any commit after the `ai-handover` tag touches src/ai/ with that trailer.
 * Without the tag nothing can be enforced, since the M0 stub in src/ai/index.ts was itself committed by
 * the build session. The tag has existed since M3.7, so the job (authorship.ts) fails a clone without it,
 * and a tag that has moved: put on a later commit, it would hide every commit before that one.
 */
import { execFileSync } from 'node:child_process';

export const HANDOVER_TAG = 'ai-handover';
/** The commit the tag was put on at the handover (M3.7, after #139). It stays there. */
export const HANDOVER_COMMIT = '47866e9a64050c17e4242d6e3be5ca1d17331a37';
const AI_PATH = 'src/ai/';
const CLAUDE_TRAILER = /^co-authored-by:\s*claude\b/im;

export type AuthorshipResult =
  { enforced: false } | { enforced: true; violations: { sha: string; reason: string }[] };

function git(cwd: string, args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
}

function lines(output: string): string[] {
  return output === '' ? [] : output.split('\n');
}

function coAuthoredByClaude(cwd: string, sha: string): boolean {
  return CLAUDE_TRAILER.test(git(cwd, ['log', '-1', '--format=%B', sha]));
}

function tagExists(cwd: string, tag: string): boolean {
  try {
    git(cwd, ['rev-parse', '--verify', '--quiet', `refs/tags/${tag}`]);
    return true;
  } catch {
    return false;
  }
}

/**
 * @param head the commit being checked (the pull request's head, or main)
 * @param base the pull request's base commit, when checking a pull request
 * @param handover the commit the tag must point at, when there is one to hold it to
 */
export function checkAuthorship({
  cwd,
  head,
  base,
  handover,
}: {
  cwd: string;
  head: string;
  base?: string;
  handover?: string;
}): AuthorshipResult {
  if (!tagExists(cwd, HANDOVER_TAG)) return { enforced: false };

  const violations = new Map<string, string>();

  const tagged = git(cwd, ['rev-parse', `refs/tags/${HANDOVER_TAG}^{commit}`]);
  if (handover !== undefined && tagged !== handover) {
    violations.set(
      tagged,
      `is where ${HANDOVER_TAG} points now, but it was put on ${handover.slice(0, 12)} at the handover and must stay there`,
    );
  }

  if (base !== undefined) {
    const touchesAi = lines(git(cwd, ['diff', '--name-only', `${base}...${head}`, '--', AI_PATH]));
    if (touchesAi.length > 0) {
      for (const sha of lines(git(cwd, ['rev-list', `${base}..${head}`]))) {
        if (coAuthoredByClaude(cwd, sha)) {
          violations.set(
            sha,
            'this pull request touches src/ai/, so it may contain only commits without a Claude co-author',
          );
        }
      }
    }
  }

  for (const sha of lines(git(cwd, ['rev-list', `${HANDOVER_TAG}..${head}`, '--', AI_PATH]))) {
    if (!violations.has(sha) && coAuthoredByClaude(cwd, sha)) {
      violations.set(sha, `touches src/ai/ after ${HANDOVER_TAG} and is co-authored by Claude`);
    }
  }

  return {
    enforced: true,
    violations: [...violations].map(([sha, reason]) => ({ sha, reason })),
  };
}
