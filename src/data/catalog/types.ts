/**
 * The reference data both datasets are built from (plan 6.1–6.3). Pure data: the seed writes it
 * to Postgres, and the generator (M1.2) and the reference engine read it directly.
 *
 * Modules under src/data, src/db and src/core that Node scripts import use relative imports with
 * `.ts` extensions, because Node runs those scripts without a bundler.
 */

export type DatasetId = 'us' | 'co';

export type Dataset = {
  id: DatasetId;
  labelEn: string;
  labelEs: string;
  /** ISO 4217. Amounts are stored in minor units for both currencies (COP shows 0 decimals). */
  currency: 'USD' | 'COP';
  /** ISO 3166 region used with the interface language for formatting (en-US, es-US, es-CO). */
  region: 'US' | 'CO';
  timeZone: string;
  weekStart: 'sun' | 'mon';
};

export type AccountKind = 'checking' | 'credit' | 'savings';

export type Account = {
  id: string;
  datasetId: DatasetId;
  kind: AccountKind;
  nameEn: string;
  nameEs: string;
  last4: string;
};

export type CategoryFlow = 'expense' | 'income' | 'transfer';

export type Category = {
  id: string;
  /** null for the twelve parents. */
  parentId: string | null;
  nameEn: string;
  nameEs: string;
  flow: CategoryFlow;
  sort: number;
};

export type NamedMerchant = {
  /** `<dataset>_<slug>`, stable across releases. */
  id: string;
  datasetId: DatasetId;
  name: string;
  /** Other names people use for it; folded into search_text. */
  aliases: string[];
  /**
   * The bank descriptor template. `{store}` becomes a store number and `{ref}` a reference code
   * when the generator writes a transaction (M1.2).
   */
  descriptor: string;
  /** A child category id. */
  categoryId: string;
  /** Typical amount in major units; the generator draws around it (M1.2). */
  typical: number;
};

/** A generated long-tail merchant (plan 6.3). `trip` ones appear only during the June trip. */
export type TailMerchant = NamedMerchant & { area: 'home' | 'trip' };

export type DatasetCatalog = {
  dataset: Dataset;
  accounts: Account[];
  merchants: NamedMerchant[];
};
