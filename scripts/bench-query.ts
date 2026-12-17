/**
 * `pnpm bench:query [url] [rounds]`: times /api/query for every view kind on both datasets, and
 * fails if any kind's p95 is over 300 ms (plan 10.3). It needs a production server with data:
 *
 *   pnpm db:up && pnpm db:migrate && pnpm db:seed && pnpm db:materialize
 *   pnpm build && pnpm start      # in another terminal
 *   pnpm bench:query
 *
 * Requests go one at a time. The first round warms the server up and doesn't count. It prints
 * the machine's load before and after, and warns when something else was using it: vet the
 * numbers with `/measure` before a pull request claims them.
 */
import { availableParallelism, loadavg } from 'node:os';

import { encodeSpec } from '../src/core/encode.ts';
import type { Filters, QuerySpec, View } from '../src/core/spec.ts';
import { DATASET_IDS } from '../src/data/catalog/index.ts';

import { isBusy, loadLine, summarize, timingTable, type Load } from './bench-lib.ts';

const BUDGET_MS = 300;
const [base = 'http://localhost:3100', roundsArg = '40'] = process.argv.slice(2);
const rounds = Number(roundsArg);
if (!Number.isInteger(rounds) || rounds < 1)
  throw new Error(`Not a number of rounds: ${roundsArg}`);

const month = (offset: number) => ({ type: 'relative', unit: 'month', offset }) as const;

/** From every row in the window to a narrow search, so each view meets its largest input. */
const FILTERS: Filters[] = [
  {},
  { period: { type: 'relative', unit: 'year', offset: 0 }, direction: 'out' },
  { period: month(-1), categories: { include: ['food'] } },
  { text: 'a', weekdays: ['fri', 'sat', 'sun'], amount: { min: 5 }, includeTransfers: true },
];

const VIEWS: View[] = [
  { kind: 'list' },
  { kind: 'list', sort: { by: 'merchant', dir: 'asc' } },
  { kind: 'total', metric: 'sum' },
  { kind: 'breakdown', metric: 'sum', by: 'parent_category' },
  { kind: 'breakdown', metric: 'avg', by: 'merchant', limit: 20 },
  { kind: 'trend', metric: 'sum', bucket: 'month' },
  { kind: 'trend', metric: 'count', bucket: 'day' },
  { kind: 'compare', metric: 'sum', with: month(-2) },
  { kind: 'compare', metric: 'sum', with: month(-2), by: 'merchant' },
];

const requests = DATASET_IDS.flatMap((ds) =>
  VIEWS.flatMap((view) =>
    FILTERS.map((filters) => {
      const spec: QuerySpec = { v: 1, filters, view };
      return { kind: view.kind, url: `${base}/api/query?ds=${ds}&s=${encodeSpec(spec)}` };
    }),
  ),
);

const load = (): Load => ({ average: loadavg()[0] ?? 0, cores: availableParallelism() });
const before = load();
console.log(loadLine('before', before));

const times = new Map<string, number[]>();
for (let round = 0; round <= rounds; round += 1) {
  for (const { kind, url } of requests) {
    const started = performance.now();
    const response = await fetch(url);
    const body = await response.text();
    const took = performance.now() - started;
    if (!response.ok) throw new Error(`${String(response.status)} from ${url}: ${body}`);
    if (round > 0) times.set(kind, [...(times.get(kind) ?? []), took]);
  }
}

const after = load();
const timings = [...times].map(([kind, list]) => summarize(kind, list));
console.log(timingTable(timings));
console.log(loadLine('after', after));
if (isBusy(before) || isBusy(after)) {
  console.warn('⚠ Find what else is running (`top`), then measure again on a quiet machine.');
}
const slow = timings.filter((t) => t.p95 > BUDGET_MS);
if (slow.length > 0) {
  console.error(`✗ Over ${BUDGET_MS} ms at p95: ${slow.map((t) => t.kind).join(', ')}.`);
  process.exit(1);
}
console.log(`✓ Every view kind is within ${BUDGET_MS} ms at p95.`);
