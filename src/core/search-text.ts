/**
 * Text folding for merchant search (plan 6.3). The stored `search_text` and every search query
 * go through the same function, so "Éxito", "EXITO" and "exito" all meet in the trigram index.
 */

/**
 * Lowercase, accents removed, apostrophes dropped, other punctuation turned into spaces.
 * Apostrophes include the look-alikes keyboards produce: ’ ‘ ´ (Spanish layouts) ʼ and `.
 */
export function foldForSearch(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/['’‘´ʼ`]/g, '')
    .replace(/[^\p{L}\p{N}&+]+/gu, ' ')
    .trim();
}

/**
 * A name as it sorts: folded, so "Éxito" sits with the E's. Stored in `merchants.sort_name` and
 * compared by code point, so Postgres and JavaScript agree on the order.
 */
export const sortName = foldForSearch;

/**
 * Lowercase with accents removed, and nothing else: for "the descriptor contains". Descriptors
 * are printable ASCII (a catalog test checks it), so folding the searched text is enough.
 */
export function foldCase(text: string): string {
  return text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
}

/** A merchant's name and aliases, folded and de-duplicated, as one searchable string. */
export function merchantSearchText(name: string, aliases: readonly string[]): string {
  const parts = [name, ...aliases].map(foldForSearch).filter((part) => part !== '');
  return [...new Set(parts)].join(' ');
}
