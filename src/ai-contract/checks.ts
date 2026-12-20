import type { z } from 'zod';

import { encodeSpec } from '../core/encode.ts';
import { checkNumbers } from '../core/numbers.ts';
import { validateSpec, type SpecCatalog } from '../core/validate.ts';

import { ExplainEventSchema, ParseOutcomeSchema } from './schemas.ts';
import type { ExplainEvent, ExplainInput, Trace } from './types.ts';

/**
 * What every answer of an AiModule must hold to (plan 8.2), as a list of what is wrong with it. The
 * contract tests run them on any module, and the evals count on the same limits.
 */

export const PARSE_LIMITS = { calls: 3, repairs: 1, ms: 15_000 } as const;
export const EXPLAIN_LIMITS = { calls: 2, sentences: 2, words: 60, ms: 30_000 } as const;
/** How long a module may take to stop once its signal fires. */
export const ABORT_MS = 2000;

const schemaProblems = (error: z.ZodError) =>
  error.issues.map((issue) => `${issue.path.map(String).join('.') || 'it'}: ${issue.message}`);

const tooMany = (what: string, count: number, most: number) =>
  count > most ? [`${String(count)} ${what}; at most ${String(most)}`] : [];

const callProblems = ({ calls }: Trace, most: number) => [
  ...(calls.length === 0 ? ['the trace has no API call'] : []),
  ...tooMany('API calls', calls.length, most),
];

export function parseProblems(outcome: unknown, catalog: SpecCatalog): string[] {
  const parsed = ParseOutcomeSchema.safeParse(outcome);
  if (!parsed.success) return schemaProblems(parsed.error);
  const { result, trace } = parsed.data;

  const specs =
    result.kind === 'query' ? [result.spec] : result.kind === 'clarify' ? result.options : [];
  const invalid = specs.flatMap((spec, i) => {
    const checked = validateSpec(spec, catalog);
    return checked.ok
      ? []
      : checked.errors.map(
          (problem) => `spec ${String(i + 1)}: ${problem.path || 'it'}: ${problem.message}`,
        );
  });
  const repeated = new Set(specs.map(encodeSpec)).size < specs.length;

  return [
    ...invalid,
    ...(repeated ? ['two options are the same'] : []),
    ...callProblems(trace, PARSE_LIMITS.calls),
    ...tooMany('repairs', trace.repairs, PARSE_LIMITS.repairs),
  ];
}

export function countWords(text: string): number {
  return text.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word)).length;
}

/** Initials and the abbreviations that can come before a capital: "P. Terry's", "St. David's". */
const ABBREVIATION = /(?<![\p{L}\p{N}])(\p{Lu}|St|Dr|Dra|Mr|Mrs|Ms|Sr|Sra|Sta|vs|Av|No)\./gu;

/** A period inside a number, a name from the facts or an abbreviation doesn't end a sentence. */
export function countSentences(
  text: string,
  locale: ExplainInput['locale'],
  names: readonly string[] = [],
): number {
  const plain = names
    .filter((name) => name.includes('.'))
    .reduce((all, name) => all.replaceAll(name, name.replaceAll('.', '')), text)
    .replace(ABBREVIATION, '$1');
  const sentences = new Intl.Segmenter(locale, { granularity: 'sentence' }).segment(plain);
  return [...sentences].filter(({ segment }) => /[\p{L}\p{N}]/u.test(segment)).length;
}

export function explainProblems(
  events: readonly unknown[],
  { facts, locale }: Pick<ExplainInput, 'facts' | 'locale'>,
): string[] {
  const read: ExplainEvent[] = [];
  for (const [i, event] of events.entries()) {
    const parsed = ExplainEventSchema.safeParse(event);
    if (!parsed.success) {
      return schemaProblems(parsed.error).map((problem) => `event ${String(i + 1)}: ${problem}`);
    }
    read.push(parsed.data);
  }

  const finals = read.filter((event) => event.type === 'done');
  const [done] = finals;
  if (!done || finals.length > 1) return [`${String(finals.length)} done events; exactly 1`];

  const { ok, unknown } = checkNumbers(done.text, facts);
  return [
    ...(read.at(-1) === done ? [] : ['events after done']),
    ...(read.length === 1 ? ['no delta before done'] : []),
    ...(done.text.trim() === '' ? ['the text is empty'] : []),
    ...(done.verified && !ok
      ? [`verified, with numbers that aren't in the facts: ${unknown.join(', ')}`]
      : []),
    // The interface hides a text that isn't verified.
    ...(!done.verified && ok ? ['not verified, though every number is in the facts'] : []),
    ...tooMany(
      'sentences',
      countSentences(done.text, locale, facts.phrases),
      EXPLAIN_LIMITS.sentences,
    ),
    ...tooMany('words', countWords(done.text), EXPLAIN_LIMITS.words),
    ...callProblems(done.trace, EXPLAIN_LIMITS.calls),
  ];
}
