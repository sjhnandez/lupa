import { DATASET_IDS } from '@/data/catalog';
import { ensureDays } from '@/data/materialize';
import { closeBudgetDays } from '@/db/ai-budget';
import { sharedDb } from '@/db/client';
import { applyRetention } from '@/db/retention';
import { isCronAuthorized } from '@/server/cron-auth';
import { reasonFor } from '@/server/reason';

/**
 * GET /api/cron/daily (plan 7.7): Vercel Cron calls it once a day, at 06:00 UTC (after local
 * midnight in Austin and Barranquilla all year; ADR 0003), with `Authorization: Bearer
 * $CRON_SECRET`. It brings both datasets' windows up to date, closes past days of the AI budget and
 * applies retention. Each step runs even if another fails; any failure is logged and makes the answer a
 * 500 that names it.
 */
export const maxDuration = 60;

type Step =
  { step: string; ok: true; result: unknown } | { step: string; ok: false; error: string };

async function attempt(step: string, run: () => Promise<unknown>): Promise<Step> {
  try {
    return { step, ok: true, result: await run() };
  } catch (error) {
    const message = reasonFor(error);
    console.error(`cron/daily: ${step} failed: ${message}`);
    return { step, ok: false, error: message };
  }
}

export async function GET(request: Request): Promise<Response> {
  if (!isCronAuthorized(request.headers.get('authorization'), process.env.CRON_SECRET)) {
    return Response.json({ error: 'unauthorized' }, { status: 401 });
  }
  const db = sharedDb();
  const steps: Step[] = [];
  for (const datasetId of DATASET_IDS) {
    steps.push(await attempt(`materialize:${datasetId}`, () => ensureDays(db, datasetId)));
  }
  steps.push(await attempt('budget', () => closeBudgetDays(db)));
  steps.push(await attempt('retention', () => applyRetention(db)));
  const failed = steps.filter((s) => !s.ok).map((s) => s.step);
  return Response.json({ steps, failed }, { status: failed.length > 0 ? 500 : 200 });
}
