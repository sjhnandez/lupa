/**
 * The authorship check (plan 11.7, ADR 0010). It fails when:
 *  - a pull request that touches src/ai/ contains any commit with a Co-Authored-By: Claude trailer;
 *  - any commit after the `ai-handover` tag touches src/ai/ with that trailer.
 * Without the tag nothing can be enforced, since the M0 stub in src/ai/index.ts was itself committed by
 * the build session. The tag has existed since M3.7, so the job (authorship.ts) fails a clone without it.
 */
import { execFileSync } from 'node:child_process';

export const HANDOVER_TAG = 'ai-handover';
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
 */
export function checkAuthorship({
  cwd,
  head,
  base,
}: {
  cwd: string;
  head: string;
  base?: string;
}): AuthorshipResult {
  if (!tagExists(cwd, HANDOVER_TAG)) return { enforced: false };

  const violations = new Map<string, string>();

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
