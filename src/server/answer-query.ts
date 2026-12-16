import { compile, compileStats } from '@/core/compile';
import type { Locale } from '@/core/describe';
import { buildResult, type QueryResult } from '@/core/result';
import type { QuerySpec } from '@/core/spec';
import { CATALOGS, describeDataset, queryContext, type DatasetId } from '@/data/catalog';
import { ensureDaysThrottled, localDate, type Clock } from '@/data/materialize';
import type { PooledDb } from '@/db/client';
import { runQuery } from '@/db/run-query';

export type QueryAnswer = {
  result: QueryResult;
  /** The statement behind the view, for "How this was answered". The tiles have one of their own. */
  sql: { text: string; params: unknown[] };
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
  try {
    await ensureDaysThrottled(db, datasetId, clock);
  } catch (error) {
    // The days already there can still answer, at worst without yesterday.
    const message = error instanceof Error ? error.message : String(error);
    console.error(`Materializing ${datasetId} before a query failed: ${message}`);
  }
  const ctx = queryContext(datasetId, today, locale);
  const view = compile(spec, ctx, { page });
  const [result, stats] = await Promise.all([
    runQuery(db.$client, view),
    runQuery(db.$client, compileStats(spec.filters, ctx)),
  ]);
  return {
    result: buildResult(spec, result, stats, locale, describeDataset(datasetId)),
    sql: { text: view.sql, params: view.params },
  };
}
