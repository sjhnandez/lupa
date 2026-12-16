import { z } from 'zod';

import { decodeSpecText } from '@/core/encode';
import { MAX_PAGE } from '@/core/query';
import { validateSpec } from '@/core/validate';
import { specCatalog } from '@/data/catalog';
import { sharedDb } from '@/db/client';
import { routing } from '@/i18n/routing';
import { answerQuery } from '@/server/answer-query';
import { appClock } from '@/server/clock';
import { DatasetParam, readParams } from '@/server/params';
import { answering, badRequest, cached, uncached } from '@/server/respond';

/**
 * GET /api/query?ds=&s=&locale=&page= (plan 7.7): runs a spec, in the same encoding as the
 * explorer's URL, and answers with a QueryAnswer. `locale` picks the language of the labels
 * (default `en`) and `page` a page of a list, from 0. Errors are in src/server/respond.ts.
 */
export const maxDuration = 15;

/** Plan 7.7. "Today" moves at midnight, so an answer may be a minute behind then. */
const CACHE_SECONDS = 60;

const Params = z.object({
  ds: DatasetParam,
  s: z.string().min(1),
  locale: z.enum(routing.locales).default(routing.defaultLocale),
  page: z
    .string()
    .regex(/^\d{1,4}$/)
    .transform(Number)
    .pipe(z.int().max(MAX_PAGE))
    .default(0),
});

const UNREADABLE = {
  too_large: 'The spec is over the size limit.',
  invalid_spec: 'The spec is not base64url-encoded JSON.',
};

export function GET(request: Request): Promise<Response> {
  return answering('api/query', async () => {
    const read = readParams(request, Params);
    if (!read.ok) return badRequest('invalid_request', read.problems);
    const { ds: datasetId, s, locale, page } = read.params;

    const decoded = decodeSpecText(s);
    if (!decoded.ok) {
      const { code } = decoded;
      return badRequest('invalid_spec', [{ code, path: '', message: UNREADABLE[code] }]);
    }
    const valid = validateSpec(decoded.value, specCatalog(datasetId));
    if (!valid.ok) return badRequest('invalid_spec', valid.errors);

    const answer = await answerQuery(
      sharedDb(),
      { datasetId, spec: valid.spec, locale, page },
      appClock(),
    );
    return answer.upToDate ? cached(answer, CACHE_SECONDS) : uncached(answer);
  });
}
