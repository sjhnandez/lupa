import { DATASET_IDS } from '@/data/catalog';
import { ensureDays, type MaterializeResult } from '@/data/materialize';
import { sharedDb } from '@/db/client';
import { applyRetention } from '@/db/retention';
import { isCronAuthorized } from '@/server/cron-auth';

/**
 * GET /api/cron/daily (plan 7.7): Vercel Cron calls it at 05:00 UTC, midnight in Bogotá, with
 * `Authorization: Bearer $CRON_SECRET`. It brings both datasets' windows up to date and applies
 * retention. Hobby fires within the hour, so /api/query also materializes on demand.
 */
export const maxDuration = 60;

export async function GET(request: Request): Promise<Response> {
  if (!isCronAuthorized(request.headers.get('authorization'), process.env.CRON_SECRET)) {
    return Response.json({ error: 'unauthorized' }, { status: 401 });
  }
  const db = sharedDb();
  const datasets: MaterializeResult[] = [];
  for (const datasetId of DATASET_IDS) datasets.push(await ensureDays(db, datasetId));
  const retention = await applyRetention(db);
  return Response.json({ datasets, retention });
}
