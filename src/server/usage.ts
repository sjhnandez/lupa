import { addDays } from '@/core/dates';
import { budgetPeriods } from '@/db/ai-budget';
import { sharedDb, type Db } from '@/db/client';
import { readUsage, type Latency } from '@/db/usage';

import { aiCaps, RESERVE_USD } from './ai-config';
import { appClock } from './clock';
import { keepFor } from './keep-for';
import {
  isLoggedResult,
  RESULTS,
  USAGE_DAYS,
  USAGE_KEPT_MINUTES,
  type Sources,
  type Usage,
} from './usage-types';

/**
 * What /stats and /api/stats show (plan 10.5): the last 30 days of `ai_requests`, and this month's budget.
 * Days and months are UTC's, like the limits and the budget.
 */

/** From this share of the cap on, the budget is running low. */
const LOW_FROM = 0.75;

function budgetState(usedUsd: number, capUsd: number): Usage['budget']['state'] {
  // In millionths, like the ledger: 4.97 + 0.03 is more than 5 in floating point.
  const micros = (usd: number) => Math.round(usd * 1_000_000);
  if (micros(usedUsd) + micros(RESERVE_USD.ask) > micros(capUsd)) return 'exhausted';
  return usedUsd >= capUsd * LOW_FROM ? 'low' : 'available';
}

export async function countUsage(db: Db, now: Date, capUsd: number): Promise<Usage> {
  const { day: today, month } = budgetPeriods(now);
  const from = addDays(today, 1 - USAGE_DAYS);
  const rows = await readUsage(db, { from, to: today, month });

  const latencyOf = (day: string | null): Latency | null => {
    const row = rows.latency.find((each) => each.day === day);
    return row ? { answers: row.answers, p50: row.p50, p95: row.p95 } : null;
  };
  const count = (source: keyof Sources, day?: string) =>
    rows.sources
      .filter((row) => row.source === source && (day === undefined || row.day === day))
      .reduce((sum, row) => sum + row.questions, 0);
  const sources = (day?: string): Sources => ({
    live: count('live', day),
    cache: count('cache', day),
    recorded: count('recorded', day),
  });

  const results = new Map<string, Usage['results'][number]>();
  for (const { route, kind, error, requests } of rows.results) {
    const code = error ?? kind;
    if (code === null) continue; // no such rows are written
    const row = results.get(code) ?? { code, questions: 0, explanations: 0 };
    row[route === 'ask' ? 'questions' : 'explanations'] += requests;
    results.set(code, row);
  }
  const place = (code: string) => (isLoggedResult(code) ? RESULTS[code] : Infinity);

  const all = sources();
  return {
    asOf: now.toISOString(),
    days: Array.from({ length: USAGE_DAYS }, (_, i) => {
      const day = addDays(from, i);
      return { day, ...sources(day), latency: latencyOf(day) };
    }),
    questions: { ...all, total: all.live + all.cache + all.recorded },
    latency: latencyOf(null),
    budget: { month, usedUsd: rows.usedUsd, capUsd, state: budgetState(rows.usedUsd, capUsd) },
    results: [...results.values()].sort(
      (a, b) => place(a.code) - place(b.code) || a.code.localeCompare(b.code),
    ),
  };
}

/**
 * The usage as of at most 5 minutes ago (plan 7.7), for the page and the route together. By the app's clock,
 * so that end-to-end tests see the days they were given; elsewhere that is the real time, which the rows
 * and the budget go by.
 */
export const recentUsage = keepFor(USAGE_KEPT_MINUTES * 60_000, () =>
  countUsage(sharedDb(), appClock()(), aiCaps().monthUsd),
);
