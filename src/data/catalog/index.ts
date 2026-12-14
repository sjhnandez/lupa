import { CATEGORIES } from './categories.ts';
import { CO } from './co.ts';
import { longTailMerchants } from './long-tail.ts';
import type { DatasetCatalog, DatasetId, NamedMerchant, TailMerchant } from './types.ts';
import { US } from './us.ts';

export { CATEGORIES, CHILD_IDS, PARENT_IDS } from './categories.ts';
export type * from './types.ts';

export const CATALOGS: Record<DatasetId, DatasetCatalog> = { us: US, co: CO };

export const DATASET_IDS: DatasetId[] = ['us', 'co'];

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
