/**
 * The database (plan 6.5, ADR 0004). Migrations in ./migrations are generated from this file by
 * `pnpm db:generate` and committed as SQL; the extension and the reader role are hand-written
 * migrations alongside them.
 *
 * The five data tables (datasets, accounts, categories, merchants, transactions) are the only
 * ones `lupa_reader` may read. Everything else is the app's own bookkeeping.
 */
import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  char,
  check,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';

export const accountKind = pgEnum('account_kind', ['checking', 'credit', 'savings']);
export const categoryFlow = pgEnum('category_flow', ['expense', 'income', 'transfer']);
export const transactionKind = pgEnum('transaction_kind', [
  'purchase',
  'refund',
  'income',
  'transfer',
  'fee',
  'interest',
]);
export const requestSource = pgEnum('request_source', ['recorded', 'cache', 'live']);
export const weekStart = pgEnum('week_start', ['sun', 'mon']);

export const datasets = pgTable('datasets', {
  id: text('id').primaryKey(),
  labelEn: text('label_en').notNull(),
  labelEs: text('label_es').notNull(),
  currency: char('currency', { length: 3 }).notNull(),
  region: char('region', { length: 2 }).notNull(),
  timeZone: text('time_zone').notNull(),
  weekStart: weekStart('week_start').notNull(),
});

export const accounts = pgTable('accounts', {
  id: text('id').primaryKey(),
  datasetId: text('dataset_id')
    .notNull()
    .references(() => datasets.id),
  kind: accountKind('kind').notNull(),
  nameEn: text('name_en').notNull(),
  nameEs: text('name_es').notNull(),
  last4: char('last4', { length: 4 }).notNull(),
});

export const categories = pgTable('categories', {
  id: text('id').primaryKey(),
  parentId: text('parent_id').references((): AnyPgColumn => categories.id),
  nameEn: text('name_en').notNull(),
  nameEs: text('name_es').notNull(),
  flow: categoryFlow('flow').notNull(),
  sort: integer('sort').notNull(),
});

export const merchants = pgTable(
  'merchants',
  {
    id: text('id').primaryKey(),
    datasetId: text('dataset_id')
      .notNull()
      .references(() => datasets.id),
    name: text('name').notNull(),
    /** The name folded by `sortName` in src/core/search-text.ts, for ordering by merchant. */
    sortName: text('sort_name').notNull().default(''),
    aliases: text('aliases')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    descriptor: text('descriptor').notNull(),
    categoryId: text('category_id')
      .notNull()
      .references(() => categories.id),
    longTail: boolean('long_tail').notNull().default(false),
    /** Name and aliases folded by src/core/search-text.ts; trigram-indexed for merchant search. */
    searchText: text('search_text').notNull(),
  },
  (table) => [
    index('merchants_dataset_idx').on(table.datasetId),
    index('merchants_search_text_trgm_idx').using('gin', table.searchText.op('gin_trgm_ops')),
  ],
);

export const transactions = pgTable(
  'transactions',
  {
    /** `txn_<dataset>_<yyyymmdd>_<n>` (plan 6.4). */
    id: text('id').primaryKey(),
    datasetId: text('dataset_id')
      .notNull()
      .references(() => datasets.id),
    accountId: text('account_id')
      .notNull()
      .references(() => accounts.id),
    postedOn: date('posted_on', { mode: 'string' }).notNull(),
    merchantId: text('merchant_id')
      .notNull()
      .references(() => merchants.id),
    descriptor: text('descriptor').notNull(),
    /** Signed minor units: money out is negative (plan 6.4). */
    amountMinor: bigint('amount_minor', { mode: 'number' }).notNull(),
    categoryId: text('category_id')
      .notNull()
      .references(() => categories.id),
    kind: transactionKind('kind').notNull(),
    /**
     * The purchase a refund reverses. Not a foreign key: materialization drops days that leave
     * the window, and the purchase can leave before its refund does.
     */
    refTxnId: text('ref_txn_id'),
  },
  (table) => [
    index('transactions_dataset_day_idx').on(table.datasetId, table.postedOn),
    index('transactions_dataset_category_day_idx').on(
      table.datasetId,
      table.categoryId,
      table.postedOn,
    ),
    index('transactions_dataset_merchant_day_idx').on(
      table.datasetId,
      table.merchantId,
      table.postedOn,
    ),
  ],
);

export const materializedDays = pgTable(
  'materialized_days',
  {
    datasetId: text('dataset_id')
      .notNull()
      .references(() => datasets.id),
    day: date('day', { mode: 'string' }).notNull(),
    /** The GENERATOR_VERSION that wrote the day; 0 marks rows from before versions existed. */
    generatorVersion: integer('generator_version').notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.datasetId, table.day] })],
);

export const aiRequests = pgTable(
  'ai_requests',
  {
    id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    route: text('route').notNull(),
    source: requestSource('source').notNull(),
    datasetId: text('dataset_id').references(() => datasets.id),
    locale: text('locale').notNull(),
    question: text('question'),
    specHash: text('spec_hash'),
    resultKind: text('result_kind'),
    errorCode: text('error_code'),
    model: text('model'),
    aiVersion: text('ai_version'),
    inputTokens: integer('input_tokens').notNull().default(0),
    outputTokens: integer('output_tokens').notNull().default(0),
    cacheReadTokens: integer('cache_read_tokens').notNull().default(0),
    cacheWriteTokens: integer('cache_write_tokens').notNull().default(0),
    costUsd: numeric('cost_usd', { precision: 12, scale: 6 }).notNull().default('0'),
    latencyMs: integer('latency_ms'),
    toolCalls: integer('tool_calls').notNull().default(0),
    ipHash: text('ip_hash'),
  },
  (table) => [index('ai_requests_created_at_idx').on(table.createdAt)],
);

export const aiCache = pgTable(
  'ai_cache',
  {
    key: text('key').primaryKey(),
    route: text('route').notNull(),
    payload: jsonb('payload').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (table) => [index('ai_cache_expires_at_idx').on(table.expiresAt)],
);

export const aiBudget = pgTable('ai_budget', {
  /** `2026-12` for a month, `2026-12-14` for a day. */
  period: text('period').primaryKey(),
  capUsd: numeric('cap_usd', { precision: 12, scale: 6 }).notNull(),
  reservedUsd: numeric('reserved_usd', { precision: 12, scale: 6 }).notNull().default('0'),
  spentUsd: numeric('spent_usd', { precision: 12, scale: 6 }).notNull().default('0'),
});

export const rateLimits = pgTable(
  'rate_limits',
  {
    key: text('key').notNull(),
    /** `h:2026121410` for an hour, `d:20261214` for a day. */
    bucket: text('bucket').notNull(),
    count: integer('count').notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.key, table.bucket] })],
);

/**
 * One row: the database host the last production build migrated. Preview branches copy it from
 * main, so a preview build that finds its own host here is on production and stops (ADR 0004).
 */
export const deployTarget = pgTable(
  'deploy_target',
  {
    id: boolean('id').primaryKey().default(true),
    productionHost: text('production_host').notNull(),
    recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [check('deploy_target_one_row', sql`${table.id}`)],
);

/**
 * The tables lupa_reader may SELECT from. 0002_reader_role grants exactly these, and the
 * integration tests check the grants against this list.
 */
export const DATA_TABLES = [
  'datasets',
  'accounts',
  'categories',
  'merchants',
  'transactions',
] as const;
