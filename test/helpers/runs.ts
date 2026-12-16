/**
 * Runs for a slow property test. Mutation testing repeats the tests for every mutant, so it sets
 * PROPERTY_RUNS_DIVISOR (vitest.stryker.config.ts) to try fewer random cases each time.
 */
export function propertyRuns(runs: number): number {
  return Math.ceil(runs / Number(process.env.PROPERTY_RUNS_DIVISOR ?? 1));
}
