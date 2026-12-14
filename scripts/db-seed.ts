/** `pnpm db:seed`: writes the catalog (datasets, accounts, categories, named merchants). Idempotent. */
import { createDb } from '../src/db/client.ts';
import { seedCatalog } from '../src/db/seed.ts';
import { databaseUrl } from '../src/db/url.ts';

const { db, pool } = createDb(databaseUrl('unpooled'), { max: 1 });
try {
  const counts = await seedCatalog(db);
  console.log(
    `✓ Seeded ${String(counts.datasets)} datasets, ${String(counts.accounts)} accounts, ${String(counts.categories)} categories and ${String(counts.merchants)} merchants.`,
  );
} finally {
  await pool.end();
}
