/**
 * Removes a closed pull request's preview deployments, which frees its Neon branch (ADR 0004).
 * Run by .github/workflows/preview-cleanup.yml with the branch in BRANCH, and VERCEL_TOKEN,
 * VERCEL_PROJECT_ID and VERCEL_TEAM_ID. Without the token it says so and changes nothing.
 */
import {
  parsePage,
  previewsOf,
  removeAll,
  type Deployment,
  type Removal,
} from './preview-cleanup-lib.ts';

const API = 'https://api.vercel.com';
const { VERCEL_TOKEN: token, VERCEL_PROJECT_ID: project, VERCEL_TEAM_ID: team } = process.env;
const branch = process.env.BRANCH ?? '';

if (!token || !project || !team) {
  console.log(
    '::notice::Preview cleanup skipped: VERCEL_PREVIEW_CLEANUP_TOKEN, VERCEL_PROJECT_ID or ' +
      'VERCEL_TEAM_ID is not set. Delete old previews by hand when previews fail with ' +
      '"Resource provisioning failed".',
  );
  process.exit(0);
}

async function vercel(path: string, init: RequestInit = {}): Promise<unknown> {
  const response = await fetch(`${API}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok)
    throw new Error(`${init.method ?? 'GET'} ${path.split('?')[0]}: ${String(response.status)}`);
  return response.json();
}

const deployments: Deployment[] = [];
for (let until: number | null = null, pages = 0; pages < 20; pages++) {
  const query = new URLSearchParams({
    projectId: project,
    teamId: team,
    target: 'preview',
    limit: '100',
  });
  if (until !== null) query.set('until', String(until));
  const page = parsePage(await vercel(`/v6/deployments?${query.toString()}`));
  deployments.push(...page.deployments);
  until = page.next;
  if (until === null) break;
}

const ids = previewsOf(deployments, branch);
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** One DELETE; a 404 means it's gone already, and a 429 is tried once more after a pause. */
async function remove(id: string, retried = false): Promise<Removal> {
  const response = await fetch(
    `${API}/v13/deployments/${encodeURIComponent(id)}?teamId=${encodeURIComponent(team ?? '')}`,
    {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token ?? ''}` },
      signal: AbortSignal.timeout(15_000),
    },
  );
  if (response.ok) return 'removed';
  if (response.status === 404) return 'gone';
  if (response.status === 429 && !retried) {
    const after = Number(response.headers.get('retry-after'));
    await wait(Math.min(Number.isFinite(after) && after > 0 ? after * 1000 : 5000, 30_000));
    return remove(id, true);
  }
  return { failed: String(response.status) };
}

const { removed, gone, failed } = await removeAll(ids, remove);
console.log(
  `Removed ${String(removed)} preview deployments of ${branch}; ${String(gone)} were gone already.`,
);
if (failed.length > 0) {
  console.error(`✗ Not removed, so the Neon branch stays: ${failed.join(', ')}.`);
  process.exit(1);
}
