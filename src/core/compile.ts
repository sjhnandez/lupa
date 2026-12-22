import { sql, type SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';

import { categories, merchants, transactions as t } from '../db/schema.ts';

import { bucketStarts, type DateRange } from './period.ts';
import {
  amountBounds,
  combine,
  comparedRanges,
  coveredRange,
  DEFAULT_GROUPS,
  groupSort,
  measure,
  pageBounds,
  statRanges,
  transfersIncluded,
  type Aggregate,
  type Change,
  type EngineResult,
  type Flow,
  type QueryContext,
  type StatsResult,
} from './query.ts';
import { oneOf, text, textOrNull } from './rows.ts';
import { foldCase, sortName } from './search-text.ts';
import { KINDS } from './spec-values.ts';
import { WEEKDAYS, type Filters, type Metric, type QuerySpec, type View } from './spec.ts';

/**
 * `compile(spec, ctx)` (plan 7.5, ADR 0005): a validated spec as one parameterized SELECT. Every
 * column and keyword comes from the mappings in this file; every value from the spec is a bound
 * parameter. No role or setting functions are emitted, so `lupa_reader` keeps holding
 * (ADR 0004). src/db/run-query.ts runs the result. Server only: it imports the database schema.
 */

type ResultRow = Record<string, unknown>;

export type CompiledQuery<Result = EngineResult> = {
  /** The SQL text and its parameters, also shown in "How this was answered". */
  sql: string;
  params: unknown[];
  /** Reads the driver's rows into the shape `execute` (or `executeStats`) returns. */
  decode: (rows: ResultRow[]) => Result;
};

type GroupBy = Extract<View, { kind: 'breakdown' }>['by'];
type Built = Pick<CompiledQuery, 'decode'> & { query: SQL };

const size = sql`abs(${t.amountMinor})`;
const isoWeekday = sql`extract(isodow from ${t.postedOn})::int`;
/** An array as one parameter: a bare array in a template would become a list of them. */
const array = (values: readonly (string | number)[]) => sql.param(values);

// Filters.

const within = (range: DateRange | null) =>
  range === null ? sql`false` : sql`${t.postedOn} between ${range.from} and ${range.to}`;

/** Parent categories stand for their children, which is what transactions carry. */
function childIds(ids: readonly string[], ctx: QueryContext): string[] {
  const named = new Set(ids);
  return ctx.categories
    .filter((c) => c.parentId !== null && (named.has(c.id) || named.has(c.parentId)))
    .map((c) => c.id);
}

/** Text to find literally inside LIKE: `%`, `_` and the escape character itself are escaped. */
function contains(text: string): string {
  return `%${foldCase(text).replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
}

const DIRECTIONS: Record<NonNullable<Filters['direction']>, SQL> = {
  out: sql`${t.amountMinor} < 0`,
  in: sql`${t.amountMinor} > 0`,
};

function where(filters: Filters, ctx: QueryContext, days: SQL): SQL {
  const { min, max } = amountBounds(filters.amount);
  const all: (SQL | undefined)[] = [
    sql`${t.datasetId} = ${ctx.datasetId}`,
    days,
    transfersIncluded(filters, ctx) ? undefined : sql`${t.kind} <> 'transfer'`,
    filters.categories?.include &&
      sql`${t.categoryId} = any(${array(childIds(filters.categories.include, ctx))})`,
    filters.categories?.exclude &&
      sql`${t.categoryId} <> all(${array(childIds(filters.categories.exclude, ctx))})`,
    filters.merchants?.include && sql`${t.merchantId} = any(${array(filters.merchants.include)})`,
    filters.merchants?.exclude && sql`${t.merchantId} <> all(${array(filters.merchants.exclude)})`,
    filters.accounts && sql`${t.accountId} = any(${array(filters.accounts)})`,
    filters.kinds && sql`${t.kind} = any(${array(filters.kinds)}::transaction_kind[])`,
    filters.direction && DIRECTIONS[filters.direction],
    min === undefined ? undefined : sql`${size} >= ${min}`,
    max === undefined ? undefined : sql`${size} <= ${max}`,
    filters.weekdays &&
      sql`${isoWeekday} = any(${array(filters.weekdays.map((d) => WEEKDAYS.indexOf(d) + 1))}::int[])`,
    filters.text === undefined
      ? undefined
      : sql`lower(${t.descriptor}) like ${contains(filters.text)}`,
  ];
  return sql.join(
    all.filter((condition) => condition !== undefined),
    sql`\n  and `,
  );
}

// Reading rows. The driver returns bigint and numeric as text; `rows.ts` checks each column.

function aggregateFrom(row: ResultRow, prefix = ''): Aggregate {
  const largest = row[`${prefix}max`];
  return {
    count: Number(row[`${prefix}count`]),
    sumMinor: Number(row[`${prefix}sum`] ?? 0),
    maxMinor: largest === null ? null : Number(largest),
  };
}

const changeFrom = (metric: Metric, current: Aggregate, previous: Aggregate): Change => ({
  current: measure(metric, current),
  previous: measure(metric, previous),
});

// Groups.

/** The grouping expression, and the tables it needs. */
const GROUPS: Record<GroupBy, { key: SQL; join: SQL }> = {
  category: { key: sql`${t.categoryId}`, join: sql`` },
  parent_category: {
    key: sql`coalesce(${categories.parentId}, ${categories.id})`,
    join: sql`\n  join ${categories} on ${categories.id} = ${t.categoryId}`,
  },
  merchant: { key: sql`${t.merchantId}`, join: sql`` },
  account: { key: sql`${t.accountId}`, join: sql`` },
  weekday: { key: isoWeekday, join: sql`` },
};

/** Orders text by code point, as JavaScript does, whatever the database's collation. */
const keyOrder = (by: GroupBy) => (by === 'weekday' ? sql`key` : sql`key collate "C"`);

const groupKey = (by: GroupBy, key: unknown) =>
  by === 'weekday' ? (WEEKDAYS[Number(key) - 1] ?? text(key, 'key')) : text(key, 'key');

/** Orders groups by what the reader sees: localized names, or the dataset's week. */
function labelOrder(by: GroupBy, ctx: QueryContext): SQL {
  if (by === 'weekday') return ctx.weekStart === 'sun' ? sql`key % 7` : sql`key`;
  if (by === 'merchant') {
    return sql`(select ${merchants.sortName} from ${merchants} where ${merchants.id} = key) collate "C"`;
  }
  const named = by === 'account' ? ctx.accounts : ctx.categories;
  const ids = named
    .map((x) => ({ id: x.id, name: sortName(ctx.locale === 'es' ? x.nameEs : x.nameEn) }))
    .sort((a, b) => (a.name === b.name ? (a.id < b.id ? -1 : 1) : a.name < b.name ? -1 : 1))
    .map((x) => x.id);
  return sql`array_position(${array(ids)}::text[], key)`;
}

/** A metric read from a group's `count`, `sum` and `max`, as `measure` reads an aggregate. */
const METRICS: Record<Metric, SQL> = {
  sum: sql`sum`,
  count: sql`count`,
  avg: sql`round(sum / count)`,
  max: sql`max`,
};

/** The same for one side of a comparison, where a side with no transactions ranks as 0. */
const SIDES: Record<Metric, Record<'current' | 'previous', SQL>> = {
  sum: { current: sql`current_sum`, previous: sql`previous_sum` },
  count: { current: sql`current_count`, previous: sql`previous_count` },
  avg: {
    current: sql`coalesce(round(current_sum / nullif(current_count, 0)), 0)`,
    previous: sql`coalesce(round(previous_sum / nullif(previous_count, 0)), 0)`,
  },
  max: { current: sql`coalesce(current_max, 0)`, previous: sql`coalesce(previous_max, 0)` },
};

const AGGREGATES = sql`count(*) as count, coalesce(sum(${size}), 0) as sum, max(${size}) as max`;

/** The sides of a comparison, as its SQL names them. */
const SIDE_NAMES = [sql`current`, sql`previous`];

/** Both sides of a comparison, from rows marked `is_current` and `is_previous`. */
const CHANGE = sql.join(
  SIDE_NAMES.map(
    (name) => sql`count(*) filter (where is_${name}) as ${name}_count,
    coalesce(sum(size) filter (where is_${name}), 0) as ${name}_sum,
    max(size) filter (where is_${name}) as ${name}_max`,
  ),
  sql`,\n    `,
);

/** The first `limit` groups one by one, and the rest merged into a row with no key. */
function splitGroups(rows: ResultRow[]) {
  return {
    shown: rows.filter((row) => row.key !== null),
    rest: rows.find((row) => row.key === null),
  };
}

// Views.

function list(
  spec: QuerySpec,
  view: Extract<View, { kind: 'list' }>,
  ctx: QueryContext,
  page: number,
): Built {
  const range = coveredRange(spec.filters.period, ctx);
  const { by, dir } = view.sort ?? { by: 'date', dir: 'desc' };
  const direction = { asc: sql`asc`, desc: sql`desc` }[dir];
  const newest = sql`posted_on desc, id desc`;
  const order = {
    date: sql`posted_on ${direction}, id ${direction}`,
    amount: sql`abs(amount_minor) ${direction}, ${newest}`,
    merchant: sql`(select ${merchants.sortName} from ${merchants} where ${merchants.id} = merchant_id) collate "C" ${direction}, ${newest}`,
  }[by];
  const { offset, size: length } = pageBounds(view.limit, page);
  return {
    query: sql`with matching as (
  select id, posted_on, account_id, merchant_id, descriptor, amount_minor, category_id, kind, ref_txn_id
  from ${t}
  where ${where(spec.filters, ctx, within(range))}
), totals as (
  select count(*) as count,
    coalesce(sum(-amount_minor) filter (where amount_minor < 0), 0) as money_out,
    coalesce(sum(amount_minor) filter (where amount_minor > 0), 0) as money_in
  from matching
), page as (
  select *, row_number() over (order by ${order}) as position
  from matching
  order by position
  limit ${length} offset ${offset}
)
select totals.count, totals.money_out, totals.money_in,
  page.id, page.posted_on::text as posted_on, page.account_id, page.merchant_id, page.descriptor,
  page.amount_minor, page.category_id, page.kind, page.ref_txn_id
from totals
left join page on true
order by page.position`,
    decode: (rows) => ({
      kind: 'list',
      range,
      page,
      // An empty page still brings the totals, on one row with no transaction.
      rows: rows
        .filter((row) => row.id !== null)
        .map((row) => ({
          id: text(row.id, 'id'),
          accountId: text(row.account_id, 'account_id'),
          postedOn: text(row.posted_on, 'posted_on'),
          merchantId: text(row.merchant_id, 'merchant_id'),
          descriptor: text(row.descriptor, 'descriptor'),
          amountMinor: Number(row.amount_minor),
          categoryId: text(row.category_id, 'category_id'),
          kind: oneOf(KINDS, row.kind, 'kind'),
          refTxnId: textOrNull(row.ref_txn_id, 'ref_txn_id'),
        })),
      count: Number(rows[0]?.count),
      outMinor: Number(rows[0]?.money_out),
      inMinor: Number(rows[0]?.money_in),
    }),
  };
}

function total(spec: QuerySpec, view: Extract<View, { kind: 'total' }>, ctx: QueryContext): Built {
  const range = coveredRange(spec.filters.period, ctx);
  return {
    query: sql`select ${AGGREGATES}
from ${t}
where ${where(spec.filters, ctx, within(range))}`,
    decode: (rows) => ({
      kind: 'total',
      range,
      ...measure(view.metric, aggregateFrom(rows[0] ?? {})),
    }),
  };
}

function breakdown(
  spec: QuerySpec,
  view: Extract<View, { kind: 'breakdown' }>,
  ctx: QueryContext,
): Built {
  const { by, metric } = view;
  const range = coveredRange(spec.filters.period, ctx);
  const order = {
    value_desc: sql`${METRICS[metric]} desc`,
    value_asc: sql`${METRICS[metric]} asc`,
    label: labelOrder(by, ctx),
  }[groupSort(view)];
  const limit = view.limit ?? DEFAULT_GROUPS;
  return {
    query: sql`with groups as (
  select ${GROUPS[by].key} as key, ${AGGREGATES}
  from ${t}${GROUPS[by].join}
  where ${where(spec.filters, ctx, within(range))}
  group by 1
), ranked as (
  select *, row_number() over (order by ${order}, ${keyOrder(by)}) as position
  from groups
)
select case when position <= ${limit} then key end as key,
  count(*) as groups, sum(count) as count, sum(sum) as sum, max(max) as max
from ranked
group by 1
order by min(position)`,
    decode: (rows) => {
      const { shown, rest } = splitGroups(rows);
      return {
        kind: 'breakdown',
        range,
        items: shown.map((row) => ({
          key: groupKey(by, row.key),
          ...measure(metric, aggregateFrom(row)),
        })),
        other: rest
          ? { groups: Number(rest.groups), ...measure(metric, aggregateFrom(rest)) }
          : null,
        total: measure(metric, combine(rows.map((row) => aggregateFrom(row)))),
      };
    },
  };
}

function trend(spec: QuerySpec, view: Extract<View, { kind: 'trend' }>, ctx: QueryContext): Built {
  const range = coveredRange(spec.filters.period, ctx);
  // date_trunc weeks start on Monday; a Sunday week is the Monday week of the next day, less one.
  const week =
    ctx.weekStart === 'mon'
      ? sql`date_trunc('week', ${t.postedOn}::timestamp)::date`
      : sql`date_trunc('week', (${t.postedOn} + 1)::timestamp)::date - 1`;
  const bucket = {
    day: sql`${t.postedOn}`,
    week,
    month: sql`date_trunc('month', ${t.postedOn}::timestamp)::date`,
  }[view.bucket];
  return {
    query: sql`select (${bucket})::text as start, ${AGGREGATES}
from ${t}
where ${where(spec.filters, ctx, within(range))}
group by 1
order by 1`,
    decode: (rows) => {
      const found = new Map(rows.map((row) => [text(row.start, 'start'), aggregateFrom(row)]));
      const starts = range === null ? [] : bucketStarts(range, view.bucket, ctx.weekStart);
      const strays = [...found.keys()].filter((start) => !starts.includes(start));
      if (strays.length > 0) throw new Error(`Buckets outside the range: ${strays.join(', ')}`);
      return {
        kind: 'trend',
        range,
        buckets: starts.map((start) => ({
          start,
          ...measure(view.metric, found.get(start) ?? combine([])),
        })),
      };
    },
  };
}

function compare(
  spec: QuerySpec,
  view: Extract<View, { kind: 'compare' }>,
  ctx: QueryContext,
): Built {
  const { metric } = view;
  const ranges = comparedRanges(spec.filters.period, view.with, ctx);
  const changeOf = (rows: ResultRow[]) =>
    changeFrom(
      metric,
      combine(rows.map((row) => aggregateFrom(row, 'current_'))),
      combine(rows.map((row) => aggregateFrom(row, 'previous_'))),
    );
  const base = { kind: 'compare' as const, ranges };

  /** The rows of either range, each marked with the sides it is on (ranges can overlap). */
  const marked = (key: SQL, join: SQL) => sql`with marked as (
  select ${key}${size} as size,
    ${within(ranges.main)} as is_current,
    ${within(ranges.comparison)} as is_previous
  from ${t}${join}
  where ${where(spec.filters, ctx, sql`(${within(ranges.main)} or ${within(ranges.comparison)})`)}
)`;

  if (view.by === undefined || view.by === 'none') {
    return {
      query: sql`${marked(sql``, sql``)}
select ${CHANGE}
from marked`,
      decode: (rows) => ({ ...base, total: changeOf(rows), items: null, other: null }),
    };
  }
  const by = view.by;
  const { current, previous } = SIDES[metric];
  return {
    query: sql`${marked(sql`${GROUPS[by].key} as key, `, GROUPS[by].join)}, groups as (
  select key,
    ${CHANGE}
  from marked
  group by key
), ranked as (
  select *, row_number() over (order by abs(${current} - ${previous}) desc, ${keyOrder(by)}) as position
  from groups
)
select case when position <= ${view.limit ?? DEFAULT_GROUPS} then key end as key, count(*) as groups,
  sum(current_count) as current_count, sum(current_sum) as current_sum, max(current_max) as current_max,
  sum(previous_count) as previous_count, sum(previous_sum) as previous_sum, max(previous_max) as previous_max
from ranked
group by 1
order by min(position)`,
    decode: (rows) => {
      const { shown, rest } = splitGroups(rows);
      return {
        ...base,
        total: changeOf(rows),
        items: shown.map((row) => ({ key: groupKey(by, row.key), ...changeOf([row]) })),
        other: rest ? { groups: Number(rest.groups), ...changeOf([rest]) } : null,
      };
    },
  };
}

export type CompileOptions = {
  /** Which page of a list, from 0. */
  page?: number;
};

function build(spec: QuerySpec, ctx: QueryContext, page: number): Built {
  const { view } = spec;
  switch (view.kind) {
    case 'list':
      return list(spec, view, ctx, page);
    case 'total':
      return total(spec, view, ctx);
    case 'breakdown':
      return breakdown(spec, view, ctx);
    case 'trend':
      return trend(spec, view, ctx);
    case 'compare':
      return compare(spec, view, ctx);
  }
}

const dialect = new PgDialect();

export function compile(
  spec: QuerySpec,
  ctx: QueryContext,
  { page = 0 }: CompileOptions = {},
): CompiledQuery {
  const { query, decode } = build(spec, ctx, page);
  const { sql: statement, params } = dialect.sqlToQuery(query);
  return { sql: statement, params, decode };
}

/** The stat tiles (plan 7.6): the spec's filters over its period and the one before it. */
export function compileStats(filters: Filters, ctx: QueryContext): CompiledQuery<StatsResult> {
  const { range, compared } = statRanges(filters.period, ctx);
  const previous = compared?.comparison ?? null;
  const flows = sql.join(
    SIDE_NAMES.map(
      (name) => sql`count(*) filter (where is_${name}) as ${name}_count,
  coalesce(sum(-amount_minor) filter (where is_${name} and amount_minor < 0), 0) as ${name}_out,
  coalesce(sum(amount_minor) filter (where is_${name} and amount_minor > 0), 0) as ${name}_in`,
    ),
    sql`,\n  `,
  );
  const { sql: statement, params } = dialect.sqlToQuery(sql`with marked as (
  select ${t.amountMinor},
    ${within(range)} as is_current,
    ${within(previous)} as is_previous
  from ${t}
  where ${where(filters, ctx, sql`(${within(range)} or ${within(previous)})`)}
)
select ${flows}
from marked`);
  const flowFrom = (row: ResultRow | undefined, side: 'current' | 'previous'): Flow => ({
    outMinor: Number(row?.[`${side}_out`]),
    inMinor: Number(row?.[`${side}_in`]),
    count: Number(row?.[`${side}_count`]),
  });
  return {
    sql: statement,
    params,
    decode: ([row]) => ({
      range,
      current: flowFrom(row, 'current'),
      previous: compared && { flow: flowFrom(row, 'previous'), ranges: compared },
    }),
  };
}
