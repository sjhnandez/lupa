import { appDeps } from '@/server/ai-deps';
import { ask } from '@/server/ask';
import { answering } from '@/server/respond';

/**
 * POST /api/ask (plan 7.8): a question becomes a query, a choice between queries or a fixed refusal. The
 * body is JSON: `question`, `locale`, `ds` and the Turnstile `token`. vercel.json sets its time limit and
 * lets it know when the visitor leaves.
 */
export function POST(request: Request): Promise<Response> {
  return answering('api/ask', () => ask(request, appDeps()));
}
