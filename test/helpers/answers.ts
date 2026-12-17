import { describeSpec } from '@/core/describe';
import { execute, executeStats } from '@/core/engine';
import { buildFacts } from '@/core/facts';
import type { Locale } from '@/core/format';
import { dataWindow } from '@/core/period';
import type { QueryTransaction } from '@/core/query';
import { buildResult } from '@/core/result';
import type { QuerySpec } from '@/core/spec';
import { describeDataset, queryContext, type DatasetId } from '@/data/catalog';
import { generateRange } from '@/data/generator/generate';
import type { QueryAnswer } from '@/server/answer-query';

/** Answers a spec in memory over the generated window, all the way to its facts. */
export function answer(
  datasetId: DatasetId,
  today: string,
  locale: Locale,
  spec: QuerySpec,
  rows: readonly QueryTransaction[] = generated(datasetId, today),
) {
  const ctx = queryContext(datasetId, today, locale);
  const dataset = describeDataset(datasetId);
  const raw = execute(spec, ctx, rows);
  const stats = executeStats(spec.filters, ctx, rows);
  const result = buildResult(spec, raw, stats, locale, dataset);
  return { raw, stats, result, facts: buildFacts(spec, result, locale, dataset) };
}

/** What /api/query would answer, without a database. The SQL is left empty. */
export function queryAnswer(
  datasetId: DatasetId,
  today: string,
  locale: Locale,
  spec: QuerySpec,
): QueryAnswer {
  return {
    result: answer(datasetId, today, locale, spec).result,
    interpretation: describeSpec(spec, locale, describeDataset(datasetId)),
    merchantNames: Object.fromEntries(
      [...(spec.filters.merchants?.include ?? []), ...(spec.filters.merchants?.exclude ?? [])].map(
        (id) => [id, describeDataset(datasetId).merchantName(id) ?? id],
      ),
    ),
    sql: { text: '', params: [] },
    upToDate: true,
  };
}

const windows = new Map<string, QueryTransaction[]>();

/** The generated window when the dataset's date is `today`. */
export function generated(datasetId: DatasetId, today: string): QueryTransaction[] {
  const key = `${datasetId} ${today}`;
  let rows = windows.get(key);
  if (!rows) {
    const { from, to } = dataWindow(today);
    rows = generateRange(datasetId, from, to);
    windows.set(key, rows);
  }
  return rows;
}
