import { compile, compileStats } from '@/core/compile';
import {
  describeSpec,
  type DescribeDataset,
  type Locale,
  type SpecDescription,
} from '@/core/describe';
import { buildResult, type QueryResult } from '@/core/result';
import type { QuerySpec } from '@/core/spec';
import { CATALOGS, describeDataset, queryContext, type DatasetId } from '@/data/catalog';
import { ensureDaysThrottled, localDate, type Clock } from '@/data/materialize';
import type { PooledDb } from '@/db/client';
import { runQuery } from '@/db/run-query';

import { reasonFor } from '@/db/reason';
import { within } from './within';

export type QueryAnswer = {
  result: QueryResult;
  /** The spec in words, and the label of each control, written by code (plan 4.5). */
  interpretation: SpecDescription;
  /** The names of the merchants in the spec, by id: the browser only has those it has searched for. */
  merchantNames: Record<string, string>;
  /** The statement behind the view, for "How this was answered". The tiles have one of their own. */
  sql: { text: string; params: unknown[] };
  /** False when missing days couldn't be added in time, so the latest ones may not be counted. */
  upToDate: boolean;
};

export type QueryRequest = {
  datasetId: DatasetId;
  /** Already through validateSpec. */
  spec: QuerySpec;
  /** The language of the names and labels in the result. */
  locale: Locale;
  /** Which page of a list, from 0. */
  page?: number;
};

/**
 * How long a question waits for missing days. Adding one takes well under a second, but another
 * process may hold the lock for a whole rebuild. With 5 seconds to connect and 2 to run, the rest
 * still fits in the route's 15.
 */
export const DAYS_TIMEOUT_MS = 4000;

/** Adds missing days; false, with the reason in the log, if that fails or takes too long. */
async function bringUpToDate(db: PooledDb, datasetId: DatasetId, clock: Clock): Promise<boolean> {
  try {
    await within(ensureDaysThrottled(db, datasetId, clock), DAYS_TIMEOUT_MS);
    return true;
  } catch (error) {
    console.error(`Materializing ${datasetId} before a query failed: ${reasonFor(error)}`);
    return false;
  }
}

/** The names of the merchants a spec includes or excludes. */
export function merchantNames(
  { filters: { merchants } }: QuerySpec,
  dataset: Pick<DescribeDataset, 'merchantName'>,
): Record<string, string> {
  const ids = [...(merchants?.include ?? []), ...(merchants?.exclude ?? [])];
  return Object.fromEntries(ids.map((id) => [id, dataset.merchantName(id) ?? id]));
}

/**
 * Answers a validated spec from the database (plan 7.1): brings the window up to date, runs the
 * view and the stat tiles side by side as `lupa_reader`, and names the result. /api/query uses it,
 * and so will the explorer's first render (M2) and Explain (M3).
 */
export async function answerQuery(
  db: PooledDb,
  { datasetId, spec, locale, page = 0 }: QueryRequest,
  clock: Clock,
): Promise<QueryAnswer> {
  const today = localDate(CATALOGS[datasetId].dataset.timeZone, clock());
  // If it fails, the days already there can still answer.
  const upToDate = await bringUpToDate(db, datasetId, clock);
  const ctx = queryContext(datasetId, today, locale);
  const view = compile(spec, ctx, { page });
  const [result, stats] = await Promise.all([
    runQuery(db.$client, view),
    runQuery(db.$client, compileStats(spec.filters, ctx)),
  ]);
  const dataset = describeDataset(datasetId);
  return {
    result: buildResult(spec, result, stats, locale, dataset),
    interpretation: describeSpec(spec, locale, dataset),
    merchantNames: merchantNames(spec, dataset),
    sql: { text: view.sql, params: view.params },
    upToDate,
  };
}
