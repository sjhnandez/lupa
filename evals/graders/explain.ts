import { EXPLAIN_LIMITS, explainProblems } from '@/ai-contract/checks';
import { ExplainEventSchema } from '@/ai-contract/schemas';
import type { Facts, Locale } from '@/ai-contract/types';
import { checkNumbers } from '@/core/numbers';
import { foldCase } from '@/core/search-text';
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
    'the of and you your was were is are with for from than this that it by at to on in most which each last past'.split(
      ' ',
    ),
  ),
  es: new Set(
    'el la los las del de y tu tus fue fueron es son con para por que en un una al se mas cada este esta entre'.split(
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

/** Whether a figure is in the text as written, and not as part of a longer number. */
export function hasFigure(text: string, figure: string): boolean {
  const literal = plainSpaces(figure).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<![\\d.,])${literal}(?!\\d|[.,]\\d)`, 'u').test(plainSpaces(text));
}

/** Grades one explanation (plan 9.3): `events` is everything the module sent. */
export function gradeExplain(
  { locale }: { locale: Locale },
  facts: Facts,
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
  if (languageOf(text, facts) !== locale) problems.push({ code: 'language' });
  if (facts.main && !hasFigure(text, facts.main.formatted)) problems.push({ code: 'main_figure' });
  const advice = adviceIn(withoutNames(text, facts));
  if (advice !== undefined) problems.push({ code: 'advice', detail: advice });
  return { problems, text, verified };
}
