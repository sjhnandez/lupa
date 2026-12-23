import { sql } from 'drizzle-orm';

import { number, oneOf, text, textOrNull } from '../core/rows.ts';

import type { Db } from './client.ts';
import { aiBudget, aiRequests, requestSource } from './schema.ts';

/** The SQL behind /stats (plan 10.5): what `ai_requests` and the budget say about a stretch of UTC days. */

export type Latency = {
  /** How many answers the percentiles are of. */
  answers: number;
  p50: number;
  p95: number;
};

export type UsageRows = {
  /**
   * Questions by day, by where the answer came from and by whether there was one: a question that failed, that
   * the budget refused or that the visitor gave up on has none. A day without questions has no row.
   */
  sources: {
    day: string;
    source: (typeof requestSource.enumValues)[number];
    answered: boolean;
    questions: number;
  }[];
  /** Milliseconds to a live answer: a row for each day that had one, and one for all of them, without a day. */
  latency: ({ day: string | null } & Latency)[];
  /** Questions and explanations by what came of them. One of `kind` and `error` is set. */
  results: {
    route: 'ask' | 'explain';
    kind: string | null;
    error: string | null;
    requests: number;
  }[];
  /** What the budget counts for the month and for the last of the days: spent, or set aside for calls under way. */
  usedUsd: { month: number; day: number };
};

/** /stats can wait for its numbers, but not for long. */
const STATEMENT_TIMEOUT = '3s';

/** From the start of the day `from` to the end of the day `to`. `month` is a period of the budget. */
export async function readUsage(
  db: Db,
  { from, to, month }: { from: string; to: string; month: string },
): Promise<UsageRows> {
  const inRange = sql`${aiRequests.createdAt} >= ${from}::date::timestamp at time zone 'UTC'
    and ${aiRequests.createdAt} < (${to}::date + 1)::timestamp at time zone 'UTC'`;
  const day = sql`to_char(${aiRequests.createdAt} at time zone 'UTC', 'YYYY-MM-DD')`;
  const answered = sql`coalesce(${aiRequests.resultKind} <> 'aborted', false)`;

  // One snapshot, so that the parts agree with each other.
  return db.transaction(
    async (tx) => {
      await tx.execute(sql.raw(`set local statement_timeout = '${STATEMENT_TIMEOUT}'`));
      const sources = await tx.execute(sql`
        select ${day} as day, ${aiRequests.source} as source, ${answered} as answered,
          count(*)::int as questions
        from ${aiRequests}
        where ${aiRequests.route} = 'ask' and ${inRange}
        group by 1, 2, 3`);
      // Only questions that got an answer. One that failed or was given up on says nothing about how long an
      // answer takes, and the budget refuses in no time at all.
      const latency = await tx.execute(sql`
        select day, count(*)::int as answers,
          percentile_cont(0.5) within group (order by latency_ms) as p50,
          percentile_cont(0.95) within group (order by latency_ms) as p95
        from (
          select ${day} as day, ${aiRequests.latencyMs} as latency_ms
          from ${aiRequests}
          where ${aiRequests.route} = 'ask' and ${aiRequests.source} = 'live' and ${inRange}
            and ${answered} and ${aiRequests.latencyMs} is not null
        ) as answered
        group by grouping sets ((day), ())
        having count(*) > 0`);
      const results = await tx.execute(sql`
        select ${aiRequests.route} as route, ${aiRequests.resultKind} as kind,
          ${aiRequests.errorCode} as error, count(*)::int as requests
        from ${aiRequests}
        where ${inRange}
        group by 1, 2, 3`);
      const budget = await tx.execute(sql`
        select ${aiBudget.period} as period, (${aiBudget.reservedUsd} + ${aiBudget.spentUsd})::float8 as used
        from ${aiBudget}
        where ${aiBudget.period} in (${month}, ${to})`);
      const used = (period: string) => {
        const row = budget.rows.find((each) => each.period === period);
        return row ? number(row.used, 'used') : 0;
      };

      return {
        sources: sources.rows.map((row) => ({
          day: text(row.day, 'day'),
          source: oneOf(requestSource.enumValues, row.source, 'source'),
          answered: row.answered === true,
          questions: number(row.questions, 'questions'),
        })),
        latency: latency.rows.map((row) => ({
          day: textOrNull(row.day, 'day'),
          answers: number(row.answers, 'answers'),
          p50: number(row.p50, 'p50'),
          p95: number(row.p95, 'p95'),
        })),
        results: results.rows.map((row) => ({
          route: oneOf(['ask', 'explain'], row.route, 'route'),
          kind: textOrNull(row.kind, 'kind'),
          error: textOrNull(row.error, 'error'),
          requests: number(row.requests, 'requests'),
        })),
        usedUsd: { month: used(month), day: used(to) },
      };
    },
    { isolationLevel: 'repeatable read', accessMode: 'read only' },
  );
}
