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
