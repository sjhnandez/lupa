import { foldCase } from './search-text.ts';

/** Plan 7.8: a question has 1 to 300 characters. */
export const MAX_QUESTION = 300;

/**
 * A question as typed, made fit to show and to send: control characters out, accents composed, and no
 * space at either end. Null when nothing is left or it is too long.
 */
export function cleanQuestion(text: string): string | null {
  const clean = text
    .replace(/\p{Cc}+/gu, ' ')
    .normalize('NFC')
    .trim();
  return clean === '' || clean.length > MAX_QUESTION ? null : clean;
}

/**
 * A question as a key (plan 7.8), so that "¿Cuánto gasté en café?" and "cuanto gaste en cafe" are the
 * same: lowercase, without accents, outer punctuation or repeated spaces. What can change the meaning
 * stays: anything inside, as in "$1.200" and "$1,200", and at the ends every symbol that isn't
 * punctuation, as in "50€", "Disney+" and "spent on 🍕". So do "#" at the start, for the fake's commands,
 * and "%" at the end, which Unicode counts as punctuation.
 */
export function normalizeQuestion(question: string): string {
  return foldCase(question)
    .replace(/\s+/g, ' ')
    .replace(/^(?:(?!#)[\p{P}\s])+|(?:(?!%)[\p{P}\s])+$/gu, '');
}
