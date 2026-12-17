import { decodeSpecText } from '@/core/encode';
import { MAX_PAGE } from '@/core/query';
import { cleanQuestion } from '@/core/question';
import type { QuerySpec } from '@/core/spec';
import { DATASET_IDS } from '@/data/catalog/datasets';
import type { DatasetId } from '@/data/catalog/types';

/** What the explorer keeps in the URL (plan 7.11). Null: not there, or not readable. */
export type UrlState = {
  /** `ds`, the dataset. */
  ds: DatasetId | null;
  /** `s`, the query. */
  s: QuerySpec | null;
  /** `q`, the question behind it. */
  q: string | null;
  /** `page`, of a list. People count from 1, so the URL does too; the code counts from 0. */
  page: number | null;
};

function readPage(text: string | null): number | null {
  const page = text !== null && /^[1-9]\d{0,3}$/.test(text) ? Number(text) - 1 : null;
  return page !== null && page <= MAX_PAGE ? page : null;
}

/**
 * Reads the explorer's URL, on the server and in the browser.
 *
 * `s` is only decoded here, not checked. The server checks it with validateSpec before the page
 * renders (src/server/explorer-url.ts) and redirects to a URL without it when it is invalid, so the
 * browser meets only specs that passed or that the app's own controls wrote. /api/query checks again.
 */
export function readUrl(params: Pick<URLSearchParams, 'get'>): UrlState {
  const ds = params.get('ds');
  const q = params.get('q');
  const decoded = decodeSpecText(params.get('s') ?? '');
  return {
    ds: DATASET_IDS.find((id) => id === ds) ?? null,
    s: decoded.ok ? (decoded.value as QuerySpec) : null,
    q: q === null ? null : cleanQuestion(q),
    page: readPage(params.get('page')),
  };
}
