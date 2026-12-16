import { z } from 'zod';

import { foldCase } from './search-text.ts';

/**
 * The QuerySpec (plan 7.3, ADR 0002): the typed question that the filter controls and the AI
 * module both produce. This schema is the source of truth; the types are inferred from it.
 * Objects are strict, so unknown keys are rejected rather than silently dropped. Catalog checks
 * (do the ids exist in this dataset?) and cross-field rules live in validateSpec.
 */

/** An id from the catalog: lower-case letters, digits and underscores. */
const Id = z.string().regex(/^[a-z0-9_]{1,64}$/);
/**
 * A local date, YYYY-MM-DD, that exists in the calendar. Years stay within what date arithmetic
 * handles: JavaScript reads the years 0 to 99 as 1900 to 1999.
 */
const LocalDate = z.iso
  .date()
  .refine((date) => date >= '1900-01-01' && date <= '2199-12-31', 'Date out of range');
/** A non-empty list with no repeats: an empty list or a repeat would mean nothing new. */
const uniqueList = <T extends z.ZodType>(item: T, max: number) =>
  z
    .array(item)
    .min(1)
    .max(max)
    .refine((values) => new Set(values).size === values.length, 'Repeated values');

export const KINDS = ['purchase', 'refund', 'income', 'transfer', 'fee', 'interest'] as const;
export const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export const PERIOD_UNITS = ['day', 'week', 'month', 'quarter', 'year'] as const;
export const METRICS = ['sum', 'count', 'avg', 'max'] as const;

export const LIMITS = {
  offset: { min: -24, max: 0 },
  span: { min: 1, max: 24 },
  lastNDays: { min: 1, max: 548 },
  listLimit: { min: 1, max: 100 },
  groupLimit: { min: 1, max: 20 },
  text: { min: 1, max: 40 },
  /** Ids per include or exclude list; the explorer never needs more. */
  ids: 50,
} as const;

export const PeriodSchema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('relative'),
    unit: z.enum(PERIOD_UNITS),
    /** 0 is the current unit, -1 the previous one. */
    offset: z.int().min(LIMITS.offset.min).max(LIMITS.offset.max),
    span: z.int().min(LIMITS.span.min).max(LIMITS.span.max).optional(),
    /** Clip the current unit to today. */
    toDate: z.boolean().optional(),
  }),
  z.strictObject({
    type: z.literal('last_n_days'),
    /** Includes today. */
    n: z.int().min(LIMITS.lastNDays.min).max(LIMITS.lastNDays.max),
  }),
  z.strictObject({
    type: z.literal('range'),
    from: LocalDate,
    /** Inclusive; defaults to today. */
    to: LocalDate.optional(),
  }),
]);

const IdList = uniqueList(Id, LIMITS.ids);
const IncludeExclude = z.strictObject({ include: IdList.optional(), exclude: IdList.optional() });
/** An absolute amount in major units (dollars, pesos), inclusive. */
const Amount = z.number().nonnegative().max(1e12);

export const FiltersSchema = z.strictObject({
  period: PeriodSchema.optional(),
  /** Parent ids include their children. */
  categories: IncludeExclude.optional(),
  merchants: IncludeExclude.optional(),
  accounts: IdList.optional(),
  kinds: uniqueList(z.enum(KINDS), KINDS.length).optional(),
  /** Omitted means both. */
  direction: z.enum(['out', 'in']).optional(),
  amount: z.strictObject({ min: Amount.optional(), max: Amount.optional() }).optional(),
  weekdays: uniqueList(z.enum(WEEKDAYS), WEEKDAYS.length).optional(),
  /**
   * Descriptor contains this, case and accent insensitive. No space at either end, and no control
   * or format characters (Postgres refuses NUL in a parameter). Accents alone are refused:
   * without them nothing is left to look for, and every descriptor contains nothing.
   */
  text: z
    .string()
    .min(LIMITS.text.min)
    .max(LIMITS.text.max)
    .regex(/^\S(?:[\s\S]*\S)?$/)
    .regex(/^[^\p{Cc}\p{Cf}]*$/u)
    .refine((text) => foldCase(text).trim() !== '', 'Nothing to look for')
    .optional(),
  includeTransfers: z.boolean().optional(),
});

const Metric = z.enum(METRICS);
const GroupLimit = z.int().min(LIMITS.groupLimit.min).max(LIMITS.groupLimit.max);

export const ViewSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('list'),
    sort: z
      .strictObject({
        by: z.enum(['date', 'amount', 'merchant']),
        dir: z.enum(['asc', 'desc']),
      })
      .optional(),
    limit: z.int().min(LIMITS.listLimit.min).max(LIMITS.listLimit.max).optional(),
  }),
  z.strictObject({ kind: z.literal('total'), metric: Metric }),
  z.strictObject({
    kind: z.literal('breakdown'),
    metric: Metric,
    by: z.enum(['category', 'parent_category', 'merchant', 'account', 'weekday']),
    sort: z.enum(['value_desc', 'value_asc', 'label']).optional(),
    /** Default 10, plus an "Other" item. */
    limit: GroupLimit.optional(),
  }),
  z.strictObject({
    kind: z.literal('trend'),
    metric: Metric,
    bucket: z.enum(['day', 'week', 'month']),
  }),
  z.strictObject({
    kind: z.literal('compare'),
    metric: Metric,
    with: PeriodSchema,
    by: z.enum(['none', 'category', 'parent_category', 'merchant']).optional(),
    limit: GroupLimit.optional(),
  }),
]);

export const QuerySpecSchema = z.strictObject({
  v: z.literal(1),
  filters: FiltersSchema,
  view: ViewSchema,
});

export type QuerySpec = z.infer<typeof QuerySpecSchema>;
export type Filters = z.infer<typeof FiltersSchema>;
export type Period = z.infer<typeof PeriodSchema>;
export type View = z.infer<typeof ViewSchema>;
export type Kind = (typeof KINDS)[number];
export type Weekday = (typeof WEEKDAYS)[number];
export type Metric = (typeof METRICS)[number];
