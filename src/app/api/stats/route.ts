import { answering, cached } from '@/server/respond';
import { recentUsage } from '@/server/usage';

/**
 * GET /api/stats (plan 7.7): the numbers of the /stats page, at most 5 minutes old. The CDN keeps an answer
 * only for what is left of those minutes.
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 15;

export function GET(): Promise<Response> {
  return answering('api/stats', async () => {
    const { value, leftMs } = await recentUsage();
    return cached(value, Math.max(1, Math.ceil(leftMs / 1000)));
  });
}
