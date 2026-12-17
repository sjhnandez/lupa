import { foldForSearch, merchantSearchText, type MerchantMatch } from '@/core/search-text';
import { allMerchants, type DatasetId } from '@/data/catalog';

/**
 * `findMerchants` without a database, for tests that need a merchant tool and not its exact ranking. It
 * has no "similar" spellings beyond a shared first half: those are Postgres's trigrams (src/db/).
 */
export function searchMerchants(datasetId: DatasetId, query: string, limit = 10): MerchantMatch[] {
  const wanted = foldForSearch(query);
  if (wanted === '') return [];
  const start = wanted.slice(0, Math.max(4, Math.ceil(wanted.length / 2)));
  const rank = { exact: 0, word: 1, similar: 2 } as const;
  const found = allMerchants(datasetId).flatMap(({ id, name, aliases, categoryId }) => {
    const names = [name, ...aliases].map(foldForSearch);
    const text = ` ${merchantSearchText(name, aliases)}`;
    const match = names.includes(wanted)
      ? 'exact'
      : text.includes(` ${wanted}`)
        ? 'word'
        : text.includes(` ${start}`)
          ? 'similar'
          : null;
    return match ? [{ id, name, categoryId, match, score: 1 - rank[match] / 4 } as const] : [];
  });
  const best = Math.min(...found.map(({ match }) => rank[match]));
  // Like the real one: guesses only when nothing better was found.
  return found
    .filter(({ match }) => match !== 'similar' || best === rank.similar)
    .sort((a, b) => rank[a.match] - rank[b.match])
    .slice(0, limit);
}
