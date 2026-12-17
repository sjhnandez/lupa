import { existsSync, readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { EXPLAIN_LIMITS, PARSE_LIMITS } from '@/ai-contract/checks';

// What only vercel.json can say about the AI routes (plan 7.8, ADR 0008). Without `supportsCancellation`,
// a route on Vercel never hears that its visitor left, and the call goes on at our cost.
const { functions } = JSON.parse(readFileSync('vercel.json', 'utf8')) as {
  functions: Record<string, { maxDuration: number; supportsCancellation: boolean }>;
};

describe('vercel.json functions', () => {
  it('names files that exist', () => {
    expect(Object.keys(functions).filter((file) => !existsSync(file))).toEqual([]);
  });

  it.each([
    ['ask', PARSE_LIMITS.ms],
    ['explain', EXPLAIN_LIMITS.ms],
  ])('lets /api/%s hear that the visitor left, and outlast its own limit', (route, ms) => {
    const file = `src/app/api/${route}/route.ts`;
    expect(functions[file]).toEqual({ maxDuration: 60, supportsCancellation: true });
    // Ten more seconds for a slow database and a slow bot check.
    expect(60_000).toBeGreaterThan(ms + 10_000);
    // Two limits for one route would leave open which one counts.
    expect(readFileSync(file, 'utf8')).not.toContain('export const maxDuration');
  });
});
