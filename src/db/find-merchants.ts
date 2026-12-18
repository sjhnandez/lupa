import type pg from 'pg';

import { number, oneOf, text } from '../core/rows.ts';
import { foldForSearch, MAX_MERCHANT_QUERY, type MerchantMatch } from '../core/search-text.ts';
import type { DatasetId } from '../data/catalog/types.ts';

import { runStatement } from './run-query.ts';

/**
 * The least similar spelling worth suggesting. On one typo in every catalog name, 99% of the right
 * merchants score above it, and the right one comes first 99% of the time (ADR 0004).
 */
export const MIN_SIMILARITY = 0.25;
export const DEFAULT_MERCHANTS = 10;
export const MAX_MERCHANTS = 50;

/**
 * Names and aliases are compared one by one: against `search_text`, which joins them, a merchant
 * with many aliases would score lower than its name deserves. pg_trgm ignores case and
 * punctuation, so the aliases need no folding here (a catalog test checks they have no accents).
 *
 * The folded query holds letters, digits, spaces, `&` and `+`, so it has nothing to escape in LIKE.
 */
const SEARCH = `select id, name, category_id, score,
  case when score = 1 then 'exact' when starts then 'word' else 'similar' end as match
from (
  select id, name, category_id, long_tail, sort_name,
    (select max(similarity($2, label)) from unnest(sort_name || aliases) as label) as score,
    ' ' || search_text like '% ' || $2 || '%' as starts
  from merchants
  where dataset_id = $1
) as scored
where starts or score >= $3
order by score = 1 desc, starts desc, starts and long_tail, score desc, long_tail,
  sort_name collate "C", id collate "C"
limit $4`;

/**
 * Merchant search (plan 6.3): what /api/merchants serves and the AI module calls as a tool.
 * Exact names and aliases come first, then names with a word that starts with the query, named
 * merchants before the long tail. Only when there are none does it suggest close spellings, the
 * closest first. Runs as `lupa_reader`. A query with no letters or digits finds nothing.
 */
export async function findMerchants(
  pool: pg.Pool,
  datasetId: DatasetId,
  query: string,
  limit = DEFAULT_MERCHANTS,
): Promise<MerchantMatch[]> {
  const folded = foldForSearch(query.slice(0, MAX_MERCHANT_QUERY));
  if (!/[\p{L}\p{N}]/u.test(folded)) return [];
  const rows = (
    await runStatement(pool, {
      sql: SEARCH,
      params: [datasetId, folded, MIN_SIMILARITY, Math.min(Math.max(1, limit), MAX_MERCHANTS)],
    })
  ).map(readRow);
  const guessing = rows[0]?.match === 'similar';
  return rows
    .filter((row) => guessing || row.match !== 'similar')
    .map((row) => ({
      id: row.id,
      name: row.name,
      categoryId: row.category_id,
      match: row.match,
      score: Math.round(row.score * 100) / 100,
    }));
}

type MerchantRow = {
  id: string;
  name: string;
  category_id: string;
  match: MerchantMatch['match'];
  score: number;
};

const MATCHES = ['exact', 'word', 'similar'] as const satisfies readonly MerchantMatch['match'][];

/** `similarity()` is a real, which the driver returns as a number. */
const readRow = (row: Record<string, unknown>): MerchantRow => ({
  id: text(row.id, 'id'),
  name: text(row.name, 'name'),
  category_id: text(row.category_id, 'category_id'),
  match: oneOf(MATCHES, row.match, 'match'),
  score: number(row.score, 'score'),
});
