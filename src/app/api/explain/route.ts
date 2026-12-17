import { appDeps } from '@/server/ai-deps';
import { explain } from '@/server/explain';
import { answering } from '@/server/respond';

/**
 * POST /api/explain (plan 7.8): a short text about a query's answer, as server-sent events. The body is
 * JSON: `s`, the query as in the explorer's URL, `ds`, `locale` and the Turnstile `token`. The numbers
 * come from our own query. vercel.json sets its time limit and lets it know when the visitor leaves.
 */
export function POST(request: Request): Promise<Response> {
  return answering('api/explain', () => explain(request, appDeps()));
}
