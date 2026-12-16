import { createParser, parseAsStringLiteral } from 'nuqs/server';

import { decodeSpecText, encodeSpec } from '@/core/encode';
import { cleanQuestion } from '@/core/question';
import type { QuerySpec } from '@/core/spec';
import { DATASET_IDS } from '@/data/catalog/datasets';

/**
 * What the explorer keeps in the URL (plan 7.11): `ds` the dataset, `s` the query and `q` the question
 * behind it. Shared by the server and the browser.
 *
 * `s` is only decoded here, not checked. The server checks it with validateSpec before the page
 * renders (src/server/explorer-url.ts) and redirects to a URL without it when it is invalid, so the
 * browser meets only specs that passed or that the app's own controls wrote. /api/query checks again.
 */
export const urlParsers = {
  ds: parseAsStringLiteral(DATASET_IDS),
  s: createParser<QuerySpec>({
    parse: (text) => {
      const decoded = decodeSpecText(text);
      return decoded.ok ? (decoded.value as QuerySpec) : null;
    },
    serialize: encodeSpec,
    eq: (a, b) => encodeSpec(a) === encodeSpec(b),
  }),
  q: createParser({ parse: cleanQuestion, serialize: (question) => question }),
};
