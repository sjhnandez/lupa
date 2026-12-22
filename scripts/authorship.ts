/**
 * `node scripts/authorship.ts`: the authorship CI job (plan 11.7). In a pull request, CI passes
 * BASE_SHA and HEAD_SHA; on main it checks HEAD against the ai-handover tag only.
 *
 * The tag has been on main since the handover (M3.7), so a clone without it can't be checked: that fails
 * rather than pass with nothing checked. So does a tag that has moved from HANDOVER_COMMIT.
 */
import { checkAuthorship, HANDOVER_COMMIT, HANDOVER_TAG } from './authorship-lib.ts';

const head = process.env.HEAD_SHA ?? 'HEAD';
const base = process.env.BASE_SHA === '' ? undefined : process.env.BASE_SHA;

// Only the tests of this job set it: their repositories have commits of their own.
const handover = process.env.AUTHORSHIP_HANDOVER_COMMIT ?? HANDOVER_COMMIT;

const result = checkAuthorship({ cwd: process.cwd(), head, base, handover });

if (!result.enforced) {
  console.error(
    `::error title=Authorship::The ${HANDOVER_TAG} tag isn't in this clone, so nothing can be checked. Fetch it (git fetch origin tag ${HANDOVER_TAG}); CI checks out with fetch-depth 0, which brings the tags.`,
  );
  process.exit(1);
}

if (result.violations.length === 0) {
  console.log(`✓ Enforced since ${HANDOVER_TAG}: no commit co-authored by Claude touches src/ai/.`);
  process.exit(0);
}

for (const { sha, reason } of result.violations) {
  console.error(`::error title=Authorship::${sha.slice(0, 12)} ${reason}`);
}
console.error(
  '\nsrc/ai/ is written by the maintainer only (CLAUDE.md, ADR 0010). Move these changes to a pull request with only commits by the maintainer.',
);
process.exit(1);
