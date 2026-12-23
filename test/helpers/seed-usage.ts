import type { Db } from '@/db/client';

import { aiBudget, aiRequests } from '../../src/db/schema.ts';

import { exampleUsage } from './usage.ts';

/**
 * Writes the made-up usage into `ai_requests` and the budget, so that /stats has something to show in the
 * end-to-end, visual and Lighthouse runs. The rows are as old as the date those runs fix. What their own
 * questions add is dated by the real time, after the 30 days that /stats counts.
 */
export async function seedUsage(db: Db): Promise<void> {
  const { days, budget } = exampleUsage;
  const rows = days.flatMap(({ day, live, cache, recorded, latency }) => {
    const about = {
      createdAt: new Date(`${day}T12:00:00Z`),
      route: 'ask',
      datasetId: 'us',
      locale: 'en',
      question: 'A made-up question',
      resultKind: 'query',
    };
    const times = (count: number, row: (i: number) => object) =>
      Array.from({ length: count }, (_, i) => ({ ...about, source: 'live' as const, ...row(i) }));
    const answers = latency?.answers ?? 0;
    return [
      ...times(answers, (i) => ({
        // The slowest takes p95, and the others p50.
        latencyMs: i === answers - 1 ? latency?.p95 : latency?.p50,
        resultKind: i === 1 ? 'clarify' : 'query',
      })),
      ...times(live - answers, () => ({
        resultKind: null,
        errorCode: 'ai_timeout',
        latencyMs: 15_000,
      })),
      ...times(cache, () => ({ source: 'cache', latencyMs: 20 })),
      ...times(recorded, () => ({ source: 'recorded', latencyMs: 5 })),
    ];
  });
  await db.insert(aiRequests).values(rows);
  await db.insert(aiRequests).values({
    createdAt: new Date(`${days.at(-1)?.day ?? ''}T12:00:00Z`),
    route: 'explain',
    source: 'live',
    datasetId: 'us',
    locale: 'en',
    resultKind: 'verified',
    latencyMs: 3100,
  });
  await db.insert(aiBudget).values({
    period: budget.month,
    capUsd: String(budget.capUsd),
    spentUsd: String(budget.usedUsd),
  });
}
