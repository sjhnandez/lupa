/**
 * `node scripts/authorship.ts`: the authorship CI job (plan 11.7). In a pull request, CI passes
 * BASE_SHA and HEAD_SHA; on main it checks HEAD against the ai-handover tag only.
 */
import { checkAuthorship, HANDOVER_TAG } from './authorship-lib.ts';

const head = process.env.HEAD_SHA ?? 'HEAD';
const base = process.env.BASE_SHA === '' ? undefined : process.env.BASE_SHA;

const result = checkAuthorship({ cwd: process.cwd(), head, base });

if (!result.enforced) {
  console.log(
    `✓ The ${HANDOVER_TAG} tag doesn't exist yet, so authorship isn't enforced (it starts at the end of M3; ADR 0010).`,
  );
  process.exit(0);
}

if (result.violations.length === 0) {
  console.log('✓ No commit co-authored by Claude touches src/ai/.');
  process.exit(0);
}

for (const { sha, reason } of result.violations) {
  console.error(`::error title=Authorship::${sha.slice(0, 12)} ${reason}`);
}
console.error(
  '\nsrc/ai/ is written by the maintainer only (CLAUDE.md, ADR 0010). Move these changes to a pull request with only commits by the maintainer.',
);
process.exit(1);
