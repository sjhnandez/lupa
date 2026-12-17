import { z } from 'zod';

import { ParseOutcomeSchema } from '@/ai-contract/schemas';
import { canonicalJson } from '@/core/encode';
import { normalizeQuestion } from '@/core/question';
import { QuerySpecSchema } from '@/core/spec';
import { DATASET_IDS, specCatalog, type DatasetId } from '@/data/catalog';
import { EXAMPLE_IDS, examples } from '@/data/examples';
import { routing, type Locale } from '@/i18n/routing';

import committed from '../../data/examples/recordings.json';

import { readOutcome } from './outcome';

/**
 * The recorded answers to the example questions (plan 4.7, 7.8): what the real module once returned, so
 * that a click on an example is instant and free. The maintainer makes them with `pnpm examples:record`.
 */
export const RecordingSchema = z.strictObject({
  id: z.enum(EXAMPLE_IDS),
  datasetId: z.enum(DATASET_IDS),
  locale: z.enum(routing.locales),
  question: z.string(),
  /** The query the example should become on that day. Once that changes, the recording is out of date. */
  expected: QuerySpecSchema,
  recordedOn: z.iso.date(),
  model: z.string(),
  aiVersion: z.string(),
  outcome: ParseOutcomeSchema,
});
export type Recording = z.output<typeof RecordingSchema>;

let stored: Recording[] | undefined;
const recordings = () => (stored ??= z.array(RecordingSchema).parse(committed));

/**
 * The recorded answer to a question, or null: when it isn't an example of this dataset in this language,
 * when nobody has recorded it, or when it no longer answers the example. "Since August" does so each
 * August, when it starts to mean another year.
 */
export function recordedAnswer(
  asked: { question: string; datasetId: DatasetId; locale: Locale; today: string },
  from: readonly Recording[] = recordings(),
): Recording | null {
  const { datasetId, locale, today } = asked;
  const wanted = normalizeQuestion(asked.question);
  const example = examples(datasetId, locale, today).find(
    ({ question }) => normalizeQuestion(question) === wanted,
  );
  const recording =
    example &&
    from.find(
      (each) =>
        each.id === example.id &&
        each.datasetId === datasetId &&
        each.locale === locale &&
        normalizeQuestion(each.question) === wanted &&
        canonicalJson(each.expected) === canonicalJson(example.spec),
    );
  return recording && readOutcome(recording.outcome, specCatalog(datasetId)) ? recording : null;
}
