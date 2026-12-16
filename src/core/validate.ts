import { canonicalJson, decodeSpecText, MAX_SPEC_BYTES } from './encode.ts';
import { QuerySpecSchema, type Period, type QuerySpec } from './spec.ts';

/**
 * `validateSpec(spec, catalog)` (plan 7.3): the schema first, then the rules the schema can't
 * express. Every problem becomes a structured error with a path, so callers (the URL decoder, the
 * API, the AI repair loop) can report or act on each one.
 */

/** The ids a spec may name in one dataset. Parent category ids count as categories. */
export type SpecCatalog = {
  categories: ReadonlySet<string>;
  merchants: ReadonlySet<string>;
  accounts: ReadonlySet<string>;
};

export type SpecErrorCode =
  | 'invalid_spec'
  | 'unknown_category'
  | 'unknown_merchant'
  | 'unknown_account'
  | 'amount_range'
  | 'date_order'
  | 'period_span'
  | 'too_large';

export type SpecError = {
  code: SpecErrorCode;
  /** Where the problem is, as a dotted path: `filters.categories.include.0`. */
  path: string;
  message: string;
};

export type ValidationResult = { ok: true; spec: QuerySpec } | { ok: false; errors: SpecError[] };

function checkIds(
  errors: SpecError[],
  ids: readonly string[] | undefined,
  known: ReadonlySet<string>,
  code: SpecErrorCode,
  path: string,
  what: string,
): void {
  ids?.forEach((id, i) => {
    if (!known.has(id)) {
      errors.push({ code, path: `${path}.${String(i)}`, message: `Unknown ${what} "${id}".` });
    }
  });
}

function checkPeriod(errors: SpecError[], period: Period | undefined, path: string): void {
  if (period?.type === 'relative' && period.offset + (period.span ?? 1) - 1 > 0) {
    errors.push({
      code: 'period_span',
      path,
      message: `A span of ${String(period.span)} from offset ${String(period.offset)} runs past the current ${period.unit}.`,
    });
  }
  if (period?.type === 'range' && period.to !== undefined && period.from > period.to) {
    errors.push({
      code: 'date_order',
      path,
      message: `The range starts (${period.from}) after it ends (${period.to}).`,
    });
  }
}

export function validateSpec(input: unknown, catalog: SpecCatalog): ValidationResult {
  const parsed = QuerySpecSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      errors: parsed.error.issues.map((issue) => ({
        code: 'invalid_spec',
        path: issue.path.map(String).join('.'),
        message: issue.message,
      })),
    };
  }
  const spec = parsed.data;
  const { filters, view } = spec;
  const errors: SpecError[] = [];

  const idLists: [
    readonly string[] | undefined,
    ReadonlySet<string>,
    SpecErrorCode,
    string,
    string,
  ][] = [
    [
      filters.categories?.include,
      catalog.categories,
      'unknown_category',
      'filters.categories.include',
      'category',
    ],
    [
      filters.categories?.exclude,
      catalog.categories,
      'unknown_category',
      'filters.categories.exclude',
      'category',
    ],
    [
      filters.merchants?.include,
      catalog.merchants,
      'unknown_merchant',
      'filters.merchants.include',
      'merchant',
    ],
    [
      filters.merchants?.exclude,
      catalog.merchants,
      'unknown_merchant',
      'filters.merchants.exclude',
      'merchant',
    ],
    [filters.accounts, catalog.accounts, 'unknown_account', 'filters.accounts', 'account'],
  ];
  for (const [ids, known, code, path, what] of idLists)
    checkIds(errors, ids, known, code, path, what);

  const { min, max } = filters.amount ?? {};
  if (min !== undefined && max !== undefined && min > max) {
    errors.push({
      code: 'amount_range',
      path: 'filters.amount',
      message: `The minimum amount (${String(min)}) is above the maximum (${String(max)}).`,
    });
  }

  checkPeriod(errors, filters.period, 'filters.period');
  if (view.kind === 'compare') checkPeriod(errors, view.with, 'view.with');

  const bytes = new TextEncoder().encode(canonicalJson(spec)).length;
  if (bytes > MAX_SPEC_BYTES) {
    errors.push({
      code: 'too_large',
      path: '',
      message: `The spec takes ${String(bytes)} bytes; the limit is ${String(MAX_SPEC_BYTES)}.`,
    });
  }

  return errors.length === 0 ? { ok: true, spec } : { ok: false, errors };
}

/**
 * The spec in a URL parameter, or null when it isn't one: not decodable, or not matching the
 * schema. Catalog checks are validateSpec's job.
 */
export function decodeSpec(text: string): QuerySpec | null {
  const decoded = decodeSpecText(text);
  if (!decoded.ok) return null;
  const parsed = QuerySpecSchema.safeParse(decoded.value);
  return parsed.success ? parsed.data : null;
}
