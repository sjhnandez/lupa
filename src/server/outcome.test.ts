import { describe, expect, it } from 'vitest';

import type { ParseOutcome, QuerySpec } from '@/ai-contract/types';
import { specCatalog } from '@/data/catalog';

import { readOutcome } from './outcome';

const uber: QuerySpec = {
  v: 1,
  filters: { merchants: { include: ['us_uber'] } },
  view: { kind: 'list' },
};
const all: QuerySpec = { v: 1, filters: {}, view: { kind: 'list' } };
const outcome = (result: ParseOutcome['result']): ParseOutcome => ({
  result,
  trace: { calls: [], toolCalls: [], repairs: 0 },
});
const clarify = (...options: QuerySpec[]) =>
  outcome({ kind: 'clarify', dimension: 'merchant', options });

describe('readOutcome', () => {
  it.each([
    outcome({ kind: 'query', spec: uber }),
    clarify(all, uber),
    outcome({ kind: 'unsupported', reason: 'off_topic' }),
  ])('reads what a module may return (%#)', (value) => {
    expect(readOutcome(JSON.parse(JSON.stringify(value)), specCatalog('us'))).toEqual(value);
  });

  it.each<[string, unknown]>([
    ['nothing', null],
    ['an error', { error: 'timeout' }],
    ['another kind', { ...outcome({ kind: 'query', spec: uber }), result: { kind: 'poem' } }],
    ['no trace', { result: { kind: 'query', spec: uber } }],
  ])('refuses %s', (_, value) => {
    expect(readOutcome(value, specCatalog('us'))).toBeNull();
  });

  it("refuses a merchant the dataset doesn't have, also as an option", () => {
    expect(readOutcome(outcome({ kind: 'query', spec: uber }), specCatalog('co'))).toBeNull();
    expect(readOutcome(clarify(all, uber), specCatalog('co'))).toBeNull();
    expect(readOutcome(clarify(uber, all), specCatalog('co'))).toBeNull();
  });
});
