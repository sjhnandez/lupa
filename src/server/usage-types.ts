import type { ParseResult } from '@/ai-contract/types';
import type { Latency } from '@/db/usage';

import type { AiFailure } from './ai-failure';

/** What /stats shows, apart from the code that counts it, which the browser can't load (usage.ts). */

/** As long as `ai_requests` keeps its rows (src/db/retention.ts). Today is one of them. */
export const USAGE_DAYS = 30;

/** How old the numbers can get (plan 7.7). */
export const USAGE_KEPT_MINUTES = 5;

/** Answers, by where they came from. */
export type Sources = { live: number; cache: number; recorded: number };

export type UsageDay = Sources & {
  /** YYYY-MM-DD */
  day: string;
  /** Null when no live question got an answer. */
  latency: Latency | null;
};

/** The first two go by the month. The others refuse the next question, as in /api/health. */
export type BudgetState = 'available' | 'low' | 'day_exhausted' | 'month_exhausted';

/** What `ai_requests` can say of a request. One that a guard before the budget turned away has no row. */
export type LoggedResult =
  | ParseResult['kind']
  | 'verified'
  | 'unverified'
  | Exclude<AiFailure['error'], 'ai_disabled' | 'no_data' | 'bot_check_failed' | 'rate_limited'>;

/** In the order of the table: answers first, then what went wrong. */
export const RESULTS: Record<LoggedResult, number> = {
  query: 0,
  clarify: 1,
  unsupported: 2,
  verified: 3,
  unverified: 4,
  aborted: 5,
  ai_busy: 6,
  ai_timeout: 7,
  ai_refused: 8,
  invalid_output: 9,
  ai_failed: 10,
  budget_exhausted: 11,
};

export const isLoggedResult = (code: string): code is LoggedResult => Object.hasOwn(RESULTS, code);

export type Usage = {
  /** When it was counted, as an ISO date and time. */
  asOf: string;
  /** Oldest first. The last one is today, so far. */
  days: UsageDay[];
  questions: Sources & {
    /** Failed, refused by the budget, or given up on. */
    unanswered: number;
    /** With and without an answer. */
    total: number;
  };
  /** Of every live question that got an answer. Null when there is none. */
  latency: Latency | null;
  budget: {
    /** YYYY-MM */
    month: string;
    usedUsd: number;
    capUsd: number;
    state: BudgetState;
  };
  /** Only what happened at least once. A code from an older version may be unknown to this one. */
  results: { code: string; questions: number; explanations: number }[];
};
