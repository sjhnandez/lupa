import { z } from 'zod';

import { DATASET_IDS } from '@/data/catalog';

import type { Problem } from './respond';

/** `ds`, the dataset: the same name as in the explorer's URL (plan 7.11). */
export const DatasetParam = z.enum(DATASET_IDS);

/**
 * Reads a request's query string. Unknown parameters are ignored, and the first of a repeated one
 * counts, as in URLSearchParams.get.
 */
export function readParams<Shape extends z.ZodRawShape>(
  request: Request,
  schema: z.ZodObject<Shape>,
): { ok: true; params: z.output<z.ZodObject<Shape>> } | { ok: false; problems: Problem[] } {
  const { searchParams } = new URL(request.url);
  const given = Object.fromEntries(
    Object.keys(schema.shape).map((name) => [name, searchParams.get(name) ?? undefined]),
  );
  const parsed = schema.safeParse(given);
  if (parsed.success) return { ok: true, params: parsed.data };
  return {
    ok: false,
    problems: parsed.error.issues.map((issue) => ({
      code: 'invalid_request',
      path: issue.path.map(String).join('.'),
      message: issue.message,
    })),
  };
}
