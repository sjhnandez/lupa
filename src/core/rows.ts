/**
 * Values read from a database row, checked. The SQL decides each column's type (bigint and numeric
 * come back as text, dates are cast to text), so a value of another type means the SQL and the
 * code that reads it disagree: say which column, rather than pass it on as something it isn't.
 */

function mismatch(column: string, expected: string, value: unknown): Error {
  const got = value === null ? 'null' : typeof value;
  return new Error(`Column ${column}: expected ${expected}, got ${got}.`);
}

export function text(value: unknown, column: string): string {
  if (typeof value === 'string') return value;
  throw mismatch(column, 'text', value);
}

export function textOrNull(value: unknown, column: string): string | null {
  return value === null ? null : text(value, column);
}

/** A column the driver returns as a JavaScript number: integer, real or double precision. */
export function number(value: unknown, column: string): number {
  if (typeof value === 'number') return value;
  throw mismatch(column, 'a number', value);
}

/** One of a fixed list of strings, such as an enum column. */
export function oneOf<const T extends string>(
  values: readonly T[],
  value: unknown,
  column: string,
): T {
  const found = values.find((candidate) => candidate === value);
  if (found === undefined) throw mismatch(column, values.join(' | '), value);
  return found;
}
