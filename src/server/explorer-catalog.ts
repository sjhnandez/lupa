import { CATALOGS, CATEGORIES, type DatasetId } from '@/data/catalog';
import type { Locale } from '@/i18n/routing';

/**
 * The names the filters offer, in the reader's language. The server sends them with the page. Merchants
 * aren't here: there are hundreds, so the browser searches for them with /api/merchants.
 */
export type ExplorerCatalog = {
  /** Each parent, followed by its children. */
  categories: { id: string; name: string; parentId: string | null }[];
  accounts: { id: string; name: string }[];
};

export function explorerCatalog(datasetId: DatasetId, locale: Locale): ExplorerCatalog {
  const name = (named: { nameEn: string; nameEs: string }) =>
    locale === 'es' ? named.nameEs : named.nameEn;
  return {
    categories: CATEGORIES.filter((c) => c.parentId === null)
      .flatMap((parent) => [parent, ...CATEGORIES.filter((c) => c.parentId === parent.id)])
      .map((c) => ({ id: c.id, name: name(c), parentId: c.parentId })),
    accounts: CATALOGS[datasetId].accounts.map((a) => ({
      id: a.id,
      name: `${name(a)} ••${a.last4}`,
    })),
  };
}
