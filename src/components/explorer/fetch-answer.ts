import { encodeSpec } from '@/core/encode';
import type { QuerySpec } from '@/core/spec';
import type { DatasetId } from '@/data/catalog/types';
import type { Locale } from '@/i18n/routing';
import type { QueryAnswer } from '@/server/answer-query';

export type AnswerRequest = { datasetId: DatasetId; spec: QuerySpec; locale: Locale };

/**
 * The key of a request in TanStack Query. The plan keys on the spec's hash; its encoding is just as
 * unique (canonical JSON), and unlike the hash it is ready at once.
 */
export const answerKey = ({ datasetId, spec, locale }: AnswerRequest) =>
  ['answer', datasetId, encodeSpec(spec), locale] as const;

/** Asks /api/query. The signal cancels it when the visitor has already moved on. */
export async function fetchAnswer(
  { datasetId, spec, locale }: AnswerRequest,
  signal: AbortSignal,
): Promise<QueryAnswer> {
  const params = new URLSearchParams({ ds: datasetId, s: encodeSpec(spec), locale });
  const response = await fetch(`/api/query?${params.toString()}`, { signal });
  if (!response.ok) throw new Error(`/api/query answered ${response.status}`);
  return (await response.json()) as QueryAnswer;
}
