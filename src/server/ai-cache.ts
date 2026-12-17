import { createHash } from 'node:crypto';

import { z } from 'zod';

import { TraceSchema } from '@/ai-contract/schemas';
import type { Facts, ModelId, ParseOutcome, QuerySpec, Trace } from '@/ai-contract/types';
import { canonicalJson } from '@/core/encode';
import { normalizeQuestion } from '@/core/question';
import type { SpecCatalog } from '@/core/validate';
import type { DatasetId } from '@/data/catalog';
import { readAiCache, writeAiCache } from '@/db/ai-cache';
import type { Db } from '@/db/client';
import type { Locale } from '@/i18n/routing';

import { readOutcome } from './outcome';

/**
 * The 24-hour cache of AI answers (plan 7.8). Only answers that passed their checks go in, so an error is
 * never repeated: the types leave no room for one.
 */

type Asked = { aiVersion: string; model: ModelId; locale: Locale };

/** A hash of all the parts. As JSON, so that no two lists of parts read the same. */
const key = (...parts: string[]) =>
  createHash('sha256').update(JSON.stringify(parts)).digest('hex');

export function askCacheKey({
  aiVersion,
  model,
  locale,
  datasetId,
  today,
  question,
}: Asked & { datasetId: DatasetId; today: string; question: string }): string {
  return key('ask', aiVersion, model, datasetId, today, locale, normalizeQuestion(question));
}

/** The facts carry the date and the data, so a new day or other numbers make another key. */
export function explainCacheKey({
  aiVersion,
  model,
  locale,
  spec,
  facts,
}: Asked & { spec: QuerySpec; facts: Facts }): string {
  return key('explain', aiVersion, model, locale, canonicalJson(spec), canonicalJson(facts));
}

/** An explanation worth keeping: one whose numbers were checked. */
export type Explanation = { text: string; verified: true; trace: Trace };

const ExplanationSchema = z.strictObject({
  text: z.string().min(1),
  verified: z.literal(true),
  trace: TraceSchema,
}) satisfies z.ZodType<Explanation>;

export async function cachedOutcome(
  db: Db,
  cacheKey: string,
  catalog: SpecCatalog,
  now: Date,
): Promise<ParseOutcome | null> {
  return readOutcome(await readAiCache(db, cacheKey, now), catalog);
}

export async function cachedExplanation(
  db: Db,
  cacheKey: string,
  now: Date,
): Promise<Explanation | null> {
  return ExplanationSchema.safeParse(await readAiCache(db, cacheKey, now)).data ?? null;
}

export function cacheOutcome(db: Db, cacheKey: string, payload: ParseOutcome, now: Date) {
  return writeAiCache(db, { key: cacheKey, route: 'ask', payload }, now);
}

export function cacheExplanation(db: Db, cacheKey: string, payload: Explanation, now: Date) {
  return writeAiCache(db, { key: cacheKey, route: 'explain', payload }, now);
}
