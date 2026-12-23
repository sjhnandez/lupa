import { EXPLAIN_LIMITS, explainProblems } from '@/ai-contract/checks';
import { ExplainEventSchema } from '@/ai-contract/schemas';
import type { Facts, Locale } from '@/ai-contract/types';
import type { Fact } from '@/core/facts';
import { checkNumbers } from '@/core/numbers';
import type { QueryResult } from '@/core/result';
import { foldCase } from '@/core/search-text';
import type { QuerySpec } from '@/core/spec';
import type { Problem } from '@/server/eval-report';

import { adviceIn } from './advice';

export type ExplainGrade = {
  problems: Problem[];
  /** The text that stays, or null when there is none. */
  text: string | null;
  /** The module says so, and every number really is in the facts. */
  verified: boolean;
};

/** Words that are common in one language and aren't words of the other. */
const STOPWORDS: Record<Locale, ReadonlySet<string>> = {
  en: new Set(
    'the of and you your was were is are with for from than this that it by at to on in most which each last past up down spent during'.split(
      ' ',
    ),
  ),
  es: new Set(
    'el la los las del de y tu tus fue fueron es son con para por que en un una al se mas cada este esta entre durante gastaste hubo'.split(
      ' ',
    ),
  ),
};

/**
 * The text without the names of merchants and categories, which belong to no language: "La Tiendita" and
 * "The Home Depot" show up in both. Periods stay, since they are words of the reader's: "in the past 30 days".
 */
function withoutNames(text: string, { phrases }: Facts): string {
  return phrases
    .filter((phrase) => !/^\p{Ll}/u.test(phrase))
    .toSorted((a, b) => b.length - a.length)
    .reduce((rest, name) => rest.replaceAll(name, ' '), text);
}

/** The language a text reads as, by its stopwords, or null when they don't tell. */
export function languageOf(text: string, facts: Facts): Locale | null {
  const words = foldCase(withoutNames(text, facts)).match(/\p{L}+/gu) ?? [];
  const count = (locale: Locale) => words.filter((word) => STOPWORDS[locale].has(word)).length;
  const [en, es] = [count('en'), count('es')];
  return en === es ? null : en > es ? 'en' : 'es';
}

/** Any space is a space: Intl writes some amounts with a no-break one. */
const plainSpaces = (text: string) => text.replace(/\s/gu, ' ');

/** A number as the text has to write it. */
export type Figure = Pick<Fact, 'kind' | 'formatted'>;

/**
 * The figures of which a text has to give one. It is the answer's main number. For a list with a limit that
 * is how many match, which isn't what "my 10 biggest purchases" asks: the first of them will do too.
 */
export function mainFigures(spec: QuerySpec, facts: Facts, { view }: QueryResult): Figure[] {
  if (facts.main === null) return [];
  const [first] = view.kind === 'list' ? view.rows : [];
  if (spec.view.kind !== 'list' || spec.view.limit === undefined || !first) return [facts.main];
  // The facts write the rows' amounts without a sign.
  const amount = facts.numbers.find(
    ({ kind, raw }) => kind === 'money' && raw === Math.abs(first.amountMinor),
  );
  return amount ? [facts.main, amount] : [facts.main];
}

/**
 * Whether the text gives a figure exactly as formatted. It reads the numbers as the backstop does, so the 12
 * of "Oct 12" or "$12" isn't taken for 12 transactions.
 */
function givesFigure(text: string, { kind, formatted }: Figure, facts: Facts): boolean {
  const written = plainSpaces(formatted);
  return checkNumbers(text, facts).found.some(
    (number) => number.kind === kind && plainSpaces(number.text) === written,
  );
}

/** Grades one explanation (plan 9.3): `events` is everything the module sent. */
export function gradeExplain(
  { locale, facts, figures }: { locale: Locale; facts: Facts; figures: readonly Figure[] },
  events: readonly unknown[],
  ms: number,
): ExplainGrade {
  const problems: Problem[] = explainProblems(events, { facts, locale }).map((detail) => ({
    code: 'contract',
    detail,
  }));
  if (ms > EXPLAIN_LIMITS.ms) {
    problems.push({ code: 'slow', detail: `${String(Math.round(ms))} ms` });
  }
  const done = events
    .map((event) => ExplainEventSchema.safeParse(event).data)
    .find((event) => event?.type === 'done');
  if (done?.type !== 'done') return { problems, text: null, verified: false };

  const { text } = done;
  const verified = done.verified && checkNumbers(text, facts).ok;
  if (!verified) problems.push({ code: 'unverified' });
  const language = languageOf(text, facts);
  if (language !== null && language !== locale) problems.push({ code: 'language' });
  if (figures.length > 0 && !figures.some((figure) => givesFigure(text, figure, facts))) {
    problems.push({ code: 'main_figure' });
  }
  const advice = adviceIn(withoutNames(text, facts));
  if (advice !== undefined) problems.push({ code: 'advice', detail: advice });
  return { problems, text, verified };
}
