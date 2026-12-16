import { z } from 'zod';

import { MAX_MERCHANT_QUERY } from '@/core/search-text';
import { sharedDb } from '@/db/client';
import { findMerchants } from '@/db/find-merchants';
import { DatasetParam, readParams } from '@/server/params';
import { answering, badRequest, cached } from '@/server/respond';

/**
 * GET /api/merchants?ds=&q= (plan 7.7): merchant search for the filter's combobox, through the
 * function the AI module gets as its tool. Answers `{ merchants: MerchantMatch[] }`, best first.
 */
export const maxDuration = 15;

/** Merchants change only with a deployment, which starts with an empty cache. */
const CACHE_SECONDS = 3600;

const Params = z.object({ ds: DatasetParam, q: z.string().trim().min(1).max(MAX_MERCHANT_QUERY) });

export function GET(request: Request): Promise<Response> {
  return answering('api/merchants', async () => {
    const read = readParams(request, Params);
    if (!read.ok) return badRequest('invalid_request', read.problems);
    const { ds, q } = read.params;
    return cached({ merchants: await findMerchants(sharedDb().$client, ds, q) }, CACHE_SECONDS);
  });
}
