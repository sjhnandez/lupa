import { DATASET_IDS, datasetFrom } from '@/data/catalog/datasets';
import type { DatasetId } from '@/data/catalog/types';
import type { Locale } from '@/i18n/routing';

/**
 * What the header's links do to the query (plan 7.11): `ds` is the dataset, `s` the query shown and
 * `q` the question behind it. The choice of dataset lives only in the URL, so links carry it along.
 */

const withQuery = (path: string, query: URLSearchParams) =>
  query.size > 0 ? `${path}?${query.toString()}` : path;

/**
 * The same page in another language, with the same dataset, query and question. The dataset is
 * always spelled out: each language has its own default, so without it `/en` to `/es` would change
 * the data as well.
 */
export function languageHref(path: string, query: URLSearchParams, locale: Locale): string {
  const next = new URLSearchParams(query);
  next.set('ds', datasetFrom(query.get('ds'), locale));
  return withQuery(path, next);
}

/**
 * The explorer with a dataset, from any page, since the other pages don't depend on it. The other
 * dataset starts from its default view: a query's merchants, accounts and amounts belong to one.
 */
export function datasetHref(
  dataset: DatasetId,
  query: URLSearchParams,
  current: DatasetId,
): string {
  const next = new URLSearchParams(dataset === current ? query : {});
  next.set('ds', dataset);
  return withQuery('/', next);
}

/** Another page of the site, keeping the dataset if the visitor has chosen one. */
export function pageHref(path: string, query: URLSearchParams): string {
  const chosen = DATASET_IDS.find((id) => id === query.get('ds'));
  return withQuery(path, new URLSearchParams(chosen ? { ds: chosen } : {}));
}
