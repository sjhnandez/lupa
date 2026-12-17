/**
 * A value that can't be missing, such as an item at an index that is known to be in range. With
 * `noUncheckedIndexedAccess`, reading `list[i]` gives `T | undefined`; this says why it can't be
 * undefined and fails loudly if it ever is, instead of a cast that would pass `undefined` on.
 */
export function must<T>(value: T | undefined, what: string): T {
  if (value === undefined) throw new Error(`Missing ${what}.`);
  return value;
}
