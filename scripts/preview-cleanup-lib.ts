/**
 * What `scripts/preview-cleanup.ts` removes when a pull request closes: the preview deployments of
 * its branch, and nothing else. A Neon preview branch goes only with its branch's last deployment,
 * and Neon Free stops at 10 branches, counting main (ADR 0004).
 */

export type Deployment = { uid: string; target: string | null; branch: string | undefined };

export type Page = { deployments: Deployment[]; next: number | null };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

/** One page of Vercel's `GET /v6/deployments`, or an error naming what it lacks. */
export function parsePage(body: unknown): Page {
  if (!isRecord(body) || !Array.isArray(body.deployments)) {
    throw new Error('Vercel answered without a list of deployments.');
  }
  const deployments = body.deployments.map((each: unknown): Deployment => {
    if (!isRecord(each) || typeof each.uid !== 'string') {
      throw new Error('Vercel listed a deployment without an id.');
    }
    const meta = isRecord(each.meta) ? each.meta : {};
    return {
      uid: each.uid,
      target: typeof each.target === 'string' ? each.target : null,
      branch: typeof meta.githubCommitRef === 'string' ? meta.githubCommitRef : undefined,
    };
  });
  const pagination = isRecord(body.pagination) ? body.pagination : {};
  return { deployments, next: typeof pagination.next === 'number' ? pagination.next : null };
}

/**
 * The ids of a branch's preview deployments. Never a production deployment, and never anything
 * for main or for a branch with no name, which would match deployments made without git.
 */
export function previewsOf(deployments: readonly Deployment[], branch: string): string[] {
  if (branch === '' || branch === 'main') return [];
  return deployments
    .filter((each) => each.branch === branch && each.target !== 'production')
    .map((each) => each.uid);
}
