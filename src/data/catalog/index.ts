import type { DescribeDataset, Locale } from '../../core/describe.ts';
import type { PeriodContext } from '../../core/period.ts';
import type { QueryContext } from '../../core/query.ts';
import { sortName } from '../../core/search-text.ts';
import type { SpecCatalog } from '../../core/validate.ts';

import { CATEGORIES } from './categories.ts';
import { CO } from './co.ts';
import { longTailMerchants } from './long-tail.ts';
import type { DatasetCatalog, DatasetId, NamedMerchant, TailMerchant } from './types.ts';
import { US } from './us.ts';

export { CATEGORIES, CHILD_IDS, PARENT_IDS } from './categories.ts';
export { DATASET_IDS, DATASETS, datasetFrom, DEFAULT_DATASET } from './datasets.ts';
export type * from './types.ts';

export const CATALOGS: Record<DatasetId, DatasetCatalog> = { us: US, co: CO };

/** The generated long tail of each dataset (plan 6.3), built once. */
export const LONG_TAIL: Record<DatasetId, TailMerchant[]> = {
  us: longTailMerchants('us'),
  co: longTailMerchants('co'),
};

/** Named merchants first, then the long tail, with `longTail` set as the merchants table has it. */
export function allMerchants(datasetId: DatasetId): (NamedMerchant & { longTail: boolean })[] {
  return [
    ...CATALOGS[datasetId].merchants.map((m) => ({ ...m, longTail: false })),
    ...LONG_TAIL[datasetId].map((m) => ({
      id: m.id,
      datasetId: m.datasetId,
      name: m.name,
      aliases: m.aliases,
      descriptor: m.descriptor,
      categoryId: m.categoryId,
      typical: m.typical,
      longTail: true,
    })),
  ];
}

export function categoryById(id: string) {
  return CATEGORIES.find((category) => category.id === id);
}

/** The ids a spec may name in this dataset, for validateSpec. */
export function specCatalog(datasetId: DatasetId): SpecCatalog {
  return {
    categories: new Set(CATEGORIES.map((c) => c.id)),
    merchants: new Set(allMerchants(datasetId).map((m) => m.id)),
    accounts: new Set(CATALOGS[datasetId].accounts.map((a) => a.id)),
  };
}

/** The names and currency describeSpec needs for this dataset. */
export function describeDataset(datasetId: DatasetId): DescribeDataset {
  const categories = new Map(CATEGORIES.map((c) => [c.id, c]));
  const merchants = new Map(allMerchants(datasetId).map((m) => [m.id, m.name]));
  const accounts = new Map(CATALOGS[datasetId].accounts.map((a) => [a.id, a]));
  return {
    id: datasetId,
    currency: CATALOGS[datasetId].dataset.currency,
    categoryName: (id, locale) => {
      const c = categories.get(id);
      return c && (locale === 'es' ? c.nameEs : c.nameEn);
    },
    merchantName: (id) => merchants.get(id),
    accountName: (id, locale) => {
      const a = accounts.get(id);
      return a && (locale === 'es' ? a.nameEs : a.nameEn);
    },
  };
}

/** What resolvePeriod needs for this dataset on a given local date. */
export function periodContext(datasetId: DatasetId, today: string): PeriodContext {
  return { today, weekStart: CATALOGS[datasetId].dataset.weekStart };
}

/** What compile and execute need to answer a spec on this dataset on a given local date. */
export function queryContext(datasetId: DatasetId, today: string, locale: Locale): QueryContext {
  return {
    ...periodContext(datasetId, today),
    datasetId,
    locale,
    categories: CATEGORIES,
    accounts: CATALOGS[datasetId].accounts,
    merchants: new Map(
      allMerchants(datasetId).map((m) => [
        m.id,
        { sortName: sortName(m.name), categoryId: m.categoryId },
      ]),
    ),
  };
}
