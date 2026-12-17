import { sharedDb } from '@/db/client';
import { runStatement } from '@/db/run-query';
import { aiStatus } from '@/server/ai-registry';
import { reasonFor } from '@/server/reason';

/**
 * GET /api/health (plan 7.7): whether the database answers, through the path every data query
 * takes; whether the AI is configured; and the AI budget. 200 when the database answers, 503 when
 * it doesn't. The explorer works without the AI, so the AI doesn't change the status.
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 15;

export type Health = {
  status: 'ok' | 'down';
  database: 'ok' | 'unreachable';
  ai: ReturnType<typeof aiStatus>;
  /** Placeholder: M3 adds the budget ledger. */
  budget: 'not_tracked';
};

export async function GET(): Promise<Response> {
  let database: Health['database'] = 'ok';
  try {
    await runStatement(sharedDb().$client, { sql: 'select 1', params: [] });
  } catch (error) {
    database = 'unreachable';
    console.error(`api/health: ${reasonFor(error)}`);
  }
  const ok = database === 'ok';
  const body: Health = {
    status: ok ? 'ok' : 'down',
    database,
    ai: aiStatus(),
    budget: 'not_tracked',
  };
  return Response.json(body, {
    status: ok ? 200 : 503,
    headers: { 'Cache-Control': 'no-store' },
  });
}
