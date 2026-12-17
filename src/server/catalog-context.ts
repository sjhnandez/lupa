import type { CatalogContext } from '@/ai-contract/types';
import { intlLocale } from '@/core/format';
import { dataWindow } from '@/core/period';
import { KINDS } from '@/core/spec-values';
import { CATALOGS, CATEGORIES, type DatasetId } from '@/data/catalog';
import type { Locale } from '@/i18n/routing';

/** What the AI gets to know about a dataset on its local date (plan 7.9). It holds no transactions. */
export function catalogContext(
  datasetId: DatasetId,
  locale: Locale,
  today: string,
): CatalogContext {
  const { dataset, accounts } = CATALOGS[datasetId];
  const named = ({ id, nameEn, nameEs }: { id: string; nameEn: string; nameEs: string }) => ({
    id,
    en: nameEn,
    es: nameEs,
  });
  return {
    dataset: datasetId,
    currency: dataset.currency,
    formattingLocale: intlLocale(locale, dataset),
    timeZone: dataset.timeZone,
    today,
    weekStart: dataset.weekStart,
    window: dataWindow(today),
    categories: CATEGORIES.filter((c) => c.parentId === null)
      .flatMap((parent) => [parent, ...CATEGORIES.filter((c) => c.parentId === parent.id)])
      .map((category) => ({ ...named(category), parentId: category.parentId })),
    accounts: accounts.map((account) => ({ ...named(account), kind: account.kind })),
    kinds: KINDS,
  };
}
