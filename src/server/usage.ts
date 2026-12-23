import { addDays } from '@/core/dates';
import { budgetPeriods, type Caps } from '@/db/ai-budget';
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
  type BudgetState,
  type Sources,
  type Usage,
} from './usage-types';

/**
 * What /stats and /api/stats show (plan 10.5): the last 30 days of `ai_requests`, and this month's budget.
 * Days and months are UTC's, like the limits and the budget.
 */

/** From this share of the month's cap on, the budget is running low. */
const LOW_FROM = 0.75;

/** Whether there is room for another question, by the rule of the guard (src/db/ai-budget.ts). */
function budgetState(used: { month: number; day: number }, caps: Caps): BudgetState {
  // In millionths, like the ledger: 4.97 + 0.03 is more than 5 in floating point.
  const micros = (usd: number) => Math.round(usd * 1_000_000);
  const full = (usd: number, cap: number) => micros(usd) + micros(RESERVE_USD.ask) > micros(cap);
  if (full(used.month, caps.monthUsd)) return 'month_exhausted';
  if (full(used.day, caps.dayUsd)) return 'day_exhausted';
  return used.month >= caps.monthUsd * LOW_FROM ? 'low' : 'available';
}

/** How long to wait for the numbers. Neon wakes up in about a second. */
const PATIENCE_MS = 5000;

export async function countUsage(db: Db, now: Date, caps: Caps): Promise<Usage> {
  const { day: today, month } = budgetPeriods(now);
  const from = addDays(today, 1 - USAGE_DAYS);
  const rows = await readUsage(db, { from, to: today, month });

  const latencyOf = (day: string | null): Latency | null => {
    const row = rows.latency.find((each) => each.day === day);
    return row ? { answers: row.answers, p50: row.p50, p95: row.p95 } : null;
  };
  const count = (source: keyof Sources, day?: string) =>
    rows.sources
      .filter((row) => row.answered && row.source === source)
      .filter((row) => day === undefined || row.day === day)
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

  const total = rows.sources.reduce((sum, row) => sum + row.questions, 0);
  const all = sources();
  return {
    asOf: now.toISOString(),
    days: Array.from({ length: USAGE_DAYS }, (_, i) => {
      const day = addDays(from, i);
      return { day, ...sources(day), latency: latencyOf(day) };
    }),
    questions: { ...all, unanswered: total - all.live - all.cache - all.recorded, total },
    latency: latencyOf(null),
    budget: {
      month,
      usedUsd: rows.usedUsd.month,
      capUsd: caps.monthUsd,
      state: budgetState(rows.usedUsd, caps),
    },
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
export const recentUsage = keepFor(
  USAGE_KEPT_MINUTES * 60_000,
  () => countUsage(sharedDb(), appClock()(), aiCaps()),
  PATIENCE_MS,
);
