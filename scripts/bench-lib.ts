/** Helpers for scripts/bench-query.ts, apart so they can be tested. */

/** The nearest-rank percentile: the smallest time that at least `p` percent of them don't exceed. */
export function percentile(times: readonly number[], p: number): number {
  if (times.length === 0) throw new Error('No times to take a percentile of.');
  const sorted = times.toSorted((a, b) => a - b);
  const rank = Math.max(1, Math.ceil((p / 100) * sorted.length));
  return sorted[rank - 1] ?? Number.NaN;
}

export type Timing = { kind: string; requests: number; p50: number; p95: number; max: number };

export function summarize(kind: string, times: readonly number[]): Timing {
  return {
    kind,
    requests: times.length,
    p50: percentile(times, 50),
    p95: percentile(times, 95),
    max: percentile(times, 100),
  };
}

/** The machine's one-minute load average and how many cores it has (`os.loadavg`, `nproc`). */
export type Load = { average: number; cores: number };

/**
 * Whether something else is using the machine: a one-minute load average above half its cores.
 * This server is shared, and a timing taken while a build or a test suite runs is noise.
 */
export function isBusy({ average, cores }: Load): boolean {
  return average > cores / 2;
}

/** One line for the output, so that the numbers carry what the machine was doing. */
export function loadLine(when: string, load: Load): string {
  const line = `Load average ${load.average.toFixed(2)} on ${String(load.cores)} cores ${when}.`;
  return isBusy(load) ? `${line} ⚠ The machine is busy: these timings may be noise.` : line;
}

/** A Markdown table, ready for the pull request. */
export function timingTable(timings: readonly Timing[]): string {
  const ms = (value: number) => value.toFixed(1);
  return [
    '| View | Requests | p50 (ms) | p95 (ms) | Max (ms) |',
    '| --- | ---: | ---: | ---: | ---: |',
    ...timings.map(
      (t) => `| ${t.kind} | ${t.requests} | ${ms(t.p50)} | ${ms(t.p95)} | ${ms(t.max)} |`,
    ),
  ].join('\n');
}
