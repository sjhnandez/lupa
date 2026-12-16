import { getTableColumns, sql, type SQL } from 'drizzle-orm';
import type { PgTable } from 'drizzle-orm/pg-core';

import { merchantSearchText, sortName } from '../core/search-text.ts';
import { allMerchants, CATALOGS, CATEGORIES, DATASET_IDS } from '../data/catalog/index.ts';

import type { Db } from './client.ts';
import { DEPLOY_LOCK_KEY } from './migrate.ts';
import { accounts, categories, datasets, merchants } from './schema.ts';

/** `SET col = excluded.col` for every column but the key, so a re-seed updates catalog edits. */
function updateFromExcluded(table: PgTable, key: string): Record<string, SQL> {
  return Object.fromEntries(
    Object.entries(getTableColumns(table))
      .filter(([name]) => name !== key)
      .map(([name, column]) => [name, sql.raw(`excluded."${column.name}"`)]),
  );
}

export type SeedCounts = {
  datasets: number;
  accounts: number;
  categories: number;
  merchants: number;
};

/**
 * Writes the reference data (plan 6.1–6.3): datasets, accounts, categories, and the named and
 * long-tail merchants, in one transaction. Idempotent: rows that exist are updated to match the
 * catalog. Transactions come from materialization (M1.3).
 *
 * Catalog ids are permanent: change names, aliases and categories freely, but never an id. The
 * seed only upserts, so a removed or renamed id stays in the database (transactions refer to it)
 * until a migration deletes it.
 */
export async function seedCatalog(db: Db): Promise<SeedCounts> {
  const datasetRows = DATASET_IDS.map((id) => CATALOGS[id].dataset);
  const accountRows = DATASET_IDS.flatMap((id) => CATALOGS[id].accounts);
  const merchantRows = DATASET_IDS.flatMap(allMerchants).map((m) => ({
    id: m.id,
    datasetId: m.datasetId,
    name: m.name,
    sortName: sortName(m.name),
    aliases: m.aliases,
    descriptor: m.descriptor,
    categoryId: m.categoryId,
    longTail: m.longTail,
    searchText: merchantSearchText(m.name, m.aliases),
  }));
  const parents = CATEGORIES.filter((c) => c.parentId === null);
  const children = CATEGORIES.filter((c) => c.parentId !== null);

  await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(${DEPLOY_LOCK_KEY})`);
    await tx
      .insert(datasets)
      .values(datasetRows)
      .onConflictDoUpdate({ target: datasets.id, set: updateFromExcluded(datasets, 'id') });
    for (const rows of [parents, children]) {
      await tx
        .insert(categories)
        .values(rows)
        .onConflictDoUpdate({ target: categories.id, set: updateFromExcluded(categories, 'id') });
    }
    await tx
      .insert(accounts)
      .values(accountRows)
      .onConflictDoUpdate({ target: accounts.id, set: updateFromExcluded(accounts, 'id') });
    await tx
      .insert(merchants)
      .values(merchantRows)
      .onConflictDoUpdate({ target: merchants.id, set: updateFromExcluded(merchants, 'id') });
  });

  return {
    datasets: datasetRows.length,
    accounts: accountRows.length,
    categories: CATEGORIES.length,
    merchants: merchantRows.length,
  };
}
