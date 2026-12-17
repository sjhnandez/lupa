import { readUrl } from '@/components/explorer/url-state';
import type { QuerySpec } from '@/core/spec';
import { validateSpec } from '@/core/validate';
import { datasetFrom, specCatalog, type DatasetId } from '@/data/catalog';
import type { Locale } from '@/i18n/routing';

export type ExplorerUrl = {
  datasetId: DatasetId;
  /** Null when the URL has none: the default view. */
  spec: QuerySpec | null;
  question: string | null;
  /** The page of a list, from 0. */
  page: number;
  /**
   * The query string without its invalid values, or null when all of them are valid. The page
   * redirects there, so the URL always says what is on screen (plan 7.11).
   */
  corrected: string | null;
};

/** What Next.js gives a page. */
type SearchParams = Record<string, string | string[] | undefined>;

/** Reads and checks the explorer's URL. Opening one with a question never asks the AI. */
export function readExplorerUrl(params: SearchParams, locale: Locale): ExplorerUrl {
  const url = readUrl({ get: (name) => [params[name]].flat()[0] ?? null });
  const datasetId = datasetFrom(url.ds, locale);
  const valid = url.s === null ? null : validateSpec(url.s, specCatalog(datasetId));
  const read = { ds: url.ds, s: valid?.ok ? valid.spec : null, q: url.q, page: url.page };

  const invalid = (['ds', 's', 'q', 'page'] as const).filter(
    (name) => params[name] !== undefined && read[name] === null,
  );
  const kept = Object.entries(params).flatMap(([name, value]) =>
    invalid.some((bad) => bad === name) || value === undefined
      ? []
      : [value].flat().map((each) => [name, each]),
  );
  return {
    datasetId,
    spec: read.s,
    question: read.q,
    page: read.page ?? 0,
    corrected: invalid.length > 0 ? new URLSearchParams(kept).toString() : null,
  };
}
