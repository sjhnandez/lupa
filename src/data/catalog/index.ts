import { CATEGORIES } from './categories.ts';
import { CO } from './co.ts';
import type { DatasetCatalog, DatasetId } from './types.ts';
import { US } from './us.ts';

export { CATEGORIES, CHILD_IDS, PARENT_IDS } from './categories.ts';
export type * from './types.ts';

export const CATALOGS: Record<DatasetId, DatasetCatalog> = { us: US, co: CO };

export const DATASET_IDS: DatasetId[] = ['us', 'co'];

export function categoryById(id: string) {
  return CATEGORIES.find((category) => category.id === id);
}
