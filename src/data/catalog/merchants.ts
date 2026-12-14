import type { DatasetId, NamedMerchant } from './types.ts';

/** [slug, display name, child category, typical amount (major units), descriptor, aliases] */
export type MerchantRow = [
  slug: string,
  name: string,
  categoryId: string,
  typical: number,
  descriptor: string,
  aliases?: string[],
];

/** Expands compact catalog rows into merchants with `<dataset>_<slug>` ids. */
export function merchants(datasetId: DatasetId, rows: MerchantRow[]): NamedMerchant[] {
  return rows.map(([slug, name, categoryId, typical, descriptor, aliases = []]) => ({
    id: `${datasetId}_${slug}`,
    datasetId,
    name,
    aliases,
    descriptor,
    categoryId,
    typical,
  }));
}
