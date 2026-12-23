import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { parse as parseYaml } from 'yaml';
import { z } from 'zod';

import { ParseOutcomeSchema } from '@/ai-contract/schemas';
import { QuerySpecSchema } from '@/core/spec';
import { DATASET_IDS } from '@/data/catalog';
import { routing } from '@/i18n/routing';

/**
 * The eval cases (plan 9.1, 9.2): what the AI module is asked, and what docs/interpretation-rules.md says
 * the answer is. They live in evals/cases/, a directory per split, in YAML so that people read them too.
 */

export const SPLITS = ['dev', 'test'] as const;
export type Split = (typeof SPLITS)[number];

/** What a parse case tests. A case's first tag is the one the counts of plan 9.1 go by. */
export const PARSE_TAGS = [
  'filter-basic',
  'amount',
  'period',
  'aggregate',
  'compare',
  'merchant-lookup',
  'clarify',
  'exclusion',
  'unsupported',
  'safety',
] as const;
export type ParseTag = (typeof PARSE_TAGS)[number];

/** The dates a case may happen on: a year's start and end, a week's start, a month's end, a plain day. */
export const TODAYS = [
  '2026-01-03',
  '2026-03-01',
  '2026-06-30',
  '2026-11-18',
  '2026-12-31',
] as const;

const base = {
  /** `<language>-<dataset>-<what>`. Reports name cases by it, so it stays once a report has it. */
  id: z.string().regex(/^(en|es)-(us|co)(-[a-z0-9]+)+$/),
  split: z.enum(SPLITS),
  /** The interface's language, which is the question's too. */
  locale: z.enum(routing.locales),
  dataset: z.enum(DATASET_IDS),
  today: z.enum(TODAYS),
  /** Which rule makes the expected answer the right one. */
  why: z.string().min(20),
};

const { dimension, options } = ParseOutcomeSchema.shape.result.options[1].shape;
const { reason } = ParseOutcomeSchema.shape.result.options[2].shape;

export const ExpectationSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('query'), spec: QuerySpecSchema }),
  z.strictObject({
    kind: z.literal('clarify'),
    dimension,
    /** An option that must be among the ones offered, when the rules say which. */
    acceptable: options.element.optional(),
  }),
  z.strictObject({
    kind: z.literal('unsupported'),
    /** Any of these will do. */
    reasons: z.array(reason).min(1),
  }),
]);
export type Expectation = z.infer<typeof ExpectationSchema>;

export const ParseCaseSchema = z.strictObject({
  ...base,
  tags: z.array(z.enum(PARSE_TAGS)).min(1),
  question: z.string(),
  /** The names in the question that have to be looked up, as it writes them (plan 8.2, S2). */
  mentions: z.array(z.string()).min(1).optional(),
  expect: ExpectationSchema,
});
export type ParseCase = z.infer<typeof ParseCaseSchema>;

export const ExplainCaseSchema = z.strictObject({ ...base, spec: QuerySpecSchema });
export type ExplainCase = z.infer<typeof ExplainCaseSchema>;

const DIRECTORY = join(import.meta.dirname, 'cases');

function load<T extends { split: Split }>(suite: string, schema: z.ZodType<T>): T[] {
  return SPLITS.flatMap((split) => {
    const directory = join(DIRECTORY, split);
    const files = readdirSync(directory).filter((name) => name.startsWith(suite));
    return files.sort().flatMap((name) => {
      const where = `evals/cases/${split}/${name}`;
      const parsed = z
        .array(schema)
        .safeParse(parseYaml(readFileSync(join(directory, name), 'utf8')));
      if (!parsed.success) throw new Error(`${where}: ${z.prettifyError(parsed.error)}`);
      if (parsed.data.some((each) => each.split !== split)) {
        throw new Error(`${where}: a case that isn't of the "${split}" split`);
      }
      return parsed.data;
    });
  });
}

/** Every case, checked against its schema. Throws with the file and the field when one is wrong. */
export const loadParseCases = (): ParseCase[] => load('parse', ParseCaseSchema);
export const loadExplainCases = (): ExplainCase[] => load('explain', ExplainCaseSchema);
