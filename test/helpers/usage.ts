import type { Usage, UsageDay } from '@/server/usage-types';

import { addDays } from '../../src/core/dates.ts';

/**
 * Made-up usage for stories, tests and the database of the end-to-end tests (seed-usage.ts). Its last day is
 * the date those tests fix, 2026-11-18. It has what a chart must cope with: days without questions, days
 * with one kind of answer, and a day with new answers between two without.
 */

export const USAGE_TODAY = '2026-11-18';

/** Each day's new, stored and recorded answers, and in milliseconds how long half and 95% of the new took. */
const DAYS: [live: number, cache: number, recorded: number, p50?: number, p95?: number][] = [
  [0, 0, 3],
  [2, 0, 5, 1900, 2300],
  [4, 1, 7, 2100, 3400],
  [3, 0, 6, 1800, 2900],
  [0, 0, 0],
  [0, 2, 4],
  [5, 1, 9, 1700, 3100],
  [7, 2, 12, 2000, 3600],
  [6, 2, 8, 2200, 4100],
  [4, 0, 5, 1900, 3000],
  [3, 1, 6, 1800, 2700],
  [0, 0, 2],
  [1, 0, 4, 2400, 2400],
  [0, 0, 5],
  [8, 3, 14, 2100, 3900],
  [12, 4, 21, 2300, 4600],
  [19, 7, 33, 2500, 5200],
  [14, 6, 25, 2200, 4300],
  [9, 3, 17, 2000, 3800],
  [6, 1, 10, 1900, 3300],
  [5, 2, 8, 1800, 3200],
  [7, 2, 11, 1900, 3500],
  [8, 1, 13, 2000, 3700],
  [6, 0, 9, 1700, 2900],
  [4, 1, 7, 1600, 2800],
  [5, 2, 6, 1800, 3100],
  [9, 3, 12, 1900, 3400],
  [11, 2, 15, 2000, 3600],
  [10, 4, 13, 1900, 3300],
  [3, 1, 4, 1800, 2600],
];

const days: UsageDay[] = DAYS.map(([live, cache, recorded, p50, p95], i) => ({
  day: addDays(USAGE_TODAY, i + 1 - DAYS.length),
  live,
  cache,
  recorded,
  latency:
    p50 === undefined || p95 === undefined
      ? null
      : // One of the 19 failed, so there is an answer fewer than there were questions.
        { answers: live === 19 ? 18 : live, p50, p95 },
}));

const sum = (key: 'live' | 'cache' | 'recorded') => days.reduce((all, day) => all + day[key], 0);
const [live, cache, recorded] = [sum('live'), sum('cache'), sum('recorded')];

export const exampleUsage: Usage = {
  asOf: `${USAGE_TODAY}T12:00:00.000Z`,
  days,
  questions: { live, cache, recorded, total: live + cache + recorded },
  latency: { answers: live - 1, p50: 2000, p95: 4200 },
  budget: { month: '2026-11', usedUsd: 1.27, capUsd: 5, state: 'available' },
  results: [
    { code: 'query', questions: live + cache + recorded - 92, explanations: 0 },
    { code: 'clarify', questions: 41, explanations: 0 },
    { code: 'unsupported', questions: 50, explanations: 0 },
    { code: 'verified', questions: 0, explanations: 63 },
    { code: 'unverified', questions: 0, explanations: 1 },
    { code: 'aborted', questions: 0, explanations: 5 },
    { code: 'ai_timeout', questions: 1, explanations: 0 },
  ],
};

/** What the page has before the first question. */
export const noUsage: Usage = {
  ...exampleUsage,
  days: days.map(({ day }) => ({ day, live: 0, cache: 0, recorded: 0, latency: null })),
  questions: { live: 0, cache: 0, recorded: 0, total: 0 },
  latency: null,
  budget: { ...exampleUsage.budget, usedUsd: 0 },
  results: [],
};
