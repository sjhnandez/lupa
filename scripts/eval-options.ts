import { parseArgs } from 'node:util';

import type { ModelId } from '../src/ai-contract/types.ts';
import { isModelId, PRICES } from '../src/core/pricing.ts';

/** The flags of `pnpm eval` (plan 9.4). */

export const USAGE = `pnpm eval [--impl fake|real|auto] [--suite parse|explain|all] [--split dev|test|all]
          [--models <id>,<id>|recommended] [--runs 3] [--concurrency 4] [--max-cost 3.00]
          [--tags clarify,safety] [--sample 20] [--write] [--gate]`;

export type EvalOptions = {
  impl: 'fake' | 'real';
  suite: 'parse' | 'explain' | 'all';
  split: 'dev' | 'test' | 'all';
  /** `recommended`: the ones the last real report recommends. */
  models: ModelId[] | 'recommended';
  runs: number;
  concurrency: number;
  maxUsd: number;
  /** Only the parse cases with one of these tags. Empty for every case. */
  tags: string[];
  /** Only this many cases, spread over the tags. */
  sample: number | null;
  /** Writes the report. Real runs always do. */
  write: boolean;
  /** Fails when the models miss the launch gate, or the run can't tell. The fake has nothing to hold to it. */
  gate: boolean;
};

const oneOf = <T extends string>(name: string, value: string, allowed: readonly T[]): T => {
  const found = allowed.find((each) => each === value);
  if (found === undefined) throw new Error(`--${name} must be one of ${allowed.join(', ')}.`);
  return found;
};

function whole(name: string, value: string, most: number): number {
  const number = Number(value);
  if (/^\d+$/.test(value) && number >= 1 && number <= most) return number;
  throw new Error(`--${name} must be a whole number from 1 to ${String(most)}.`);
}

const listed = (value: string) => value.split(',').map((each) => each.trim());

function modelsFrom(value: string): EvalOptions['models'] {
  if (value === 'recommended') return value;
  const ids = [...new Set(listed(value))];
  const models = ids.filter(isModelId);
  if (models.length === ids.length) return models;
  throw new Error(`--models must be "recommended" or among ${Object.keys(PRICES).join(', ')}.`);
}

/**
 * Reads the flags. Throws with what is wrong, before anything is asked or spent. `isStub` settles `--impl
 * auto`: the real module, or the fake until it is written, so that evals.yml can run before that.
 */
export function readOptions(
  args: readonly string[],
  tags: readonly string[],
  isStub: () => boolean,
): EvalOptions {
  const { values } = parseArgs({
    // pnpm passes a "--" along when there is one.
    args: args.filter((arg) => arg !== '--'),
    options: {
      impl: { type: 'string', default: 'fake' },
      suite: { type: 'string', default: 'all' },
      split: { type: 'string', default: 'all' },
      models: { type: 'string', default: Object.keys(PRICES).join(',') },
      runs: { type: 'string' },
      concurrency: { type: 'string', default: '4' },
      'max-cost': { type: 'string', default: '3.00' },
      tags: { type: 'string' },
      sample: { type: 'string' },
      write: { type: 'boolean', default: false },
      gate: { type: 'boolean', default: false },
    },
  });
  const asked = oneOf('impl', values.impl, ['fake', 'real', 'auto']);
  const impl = asked === 'auto' ? (isStub() ? 'fake' : 'real') : asked;
  const maxCost = values['max-cost'];
  if (!/^\d+(\.\d+)?$/.test(maxCost)) throw new Error('--max-cost must be an amount in USD.');
  return {
    impl,
    suite: oneOf('suite', values.suite, ['parse', 'explain', 'all']),
    split: oneOf('split', values.split, ['dev', 'test', 'all']),
    models: modelsFrom(values.models),
    // The fake answers the same every time.
    runs: whole('runs', values.runs ?? (impl === 'fake' ? '1' : '3'), 10),
    concurrency: whole('concurrency', values.concurrency, 16),
    maxUsd: Number(maxCost),
    tags: values.tags === undefined ? [] : listed(values.tags).map((t) => oneOf('tags', t, tags)),
    sample: values.sample === undefined ? null : whole('sample', values.sample, 144),
    write: values.write || impl === 'real',
    gate: values.gate,
  };
}
