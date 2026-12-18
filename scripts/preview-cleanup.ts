/**
 * Removes a closed pull request's preview deployments, which frees its Neon branch (ADR 0004).
 * Run by .github/workflows/preview-cleanup.yml with the branch in BRANCH, and VERCEL_TOKEN,
 * VERCEL_PROJECT_ID and VERCEL_TEAM_ID. Without the token it says so and changes nothing.
 */
import { parsePage, previewsOf, type Deployment } from './preview-cleanup-lib.ts';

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
for (const id of ids) {
  await vercel(`/v13/deployments/${encodeURIComponent(id)}?teamId=${encodeURIComponent(team)}`, {
    method: 'DELETE',
  });
}
console.log(`✓ Removed ${String(ids.length)} preview deployments of ${branch}.`);
