import { describe, expect, it } from 'vitest';

import { readOptions } from './eval-options';

const read = (...args: string[]) => readOptions(args, ['clarify', 'safety'], () => false);

describe('the flags of pnpm eval', () => {
  it('ask the fake everything once, and write nothing, by default', () => {
    expect(read()).toEqual({
      impl: 'fake',
      suite: 'all',
      split: 'all',
      models: ['claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-opus-5-5'],
      runs: 1,
      concurrency: 4,
      maxUsd: 3,
      tags: [],
      sample: null,
      write: false,
      gate: false,
    });
  });

  it('settle "auto": the real module, or the fake while that is the stub', () => {
    const auto = (isStub: boolean) => readOptions(['--impl', 'auto'], [], () => isStub);
    expect(auto(false)).toMatchObject({ impl: 'real', runs: 3, write: true });
    expect(auto(true)).toMatchObject({ impl: 'fake', runs: 1, write: false });
  });

  it('ask the real module three times, and always write the report', () => {
    expect(read('--impl', 'real')).toMatchObject({ impl: 'real', runs: 3, write: true });
    // pnpm passes a "--" along when there is one.
    expect(read('--', '--impl', 'real', '--runs', '1')).toMatchObject({ runs: 1 });
  });

  it('read lists and amounts', () => {
    expect(
      read(
        ...['--suite', 'parse', '--split', 'dev', '--max-cost', '12.5', '--tags', 'safety,clarify'],
        ...['--models', 'claude-opus-5-5, claude-opus-5-5,claude-haiku-5-5', '--sample', '20'],
      ),
    ).toMatchObject({
      suite: 'parse',
      split: 'dev',
      maxUsd: 12.5,
      tags: ['safety', 'clarify'],
      models: ['claude-opus-5-5', 'claude-haiku-5-5'],
      sample: 20,
    });
    expect(read('--models', 'recommended').models).toBe('recommended');
  });

  it.each([
    [['--impl', 'live'], '--impl must be one of fake, real, auto.'],
    [['--split', 'train'], '--split must be one of dev, test, all.'],
    [['--models', 'claude-haiku-5-5,gpt'], '--models must be "recommended" or among'],
    [['--models', ''], '--models must be'],
    [['--runs', '0'], '--runs must be a whole number from 1 to 10.'],
    [['--runs', '1.5'], '--runs must be'],
    [['--max-cost', 'all'], '--max-cost must be an amount in USD.'],
    [['--max-cost', '1e9'], '--max-cost must be'],
    [['--max-cost='], '--max-cost must be'],
    [['--tags', 'clarify,saftey'], '--tags must be one of clarify, safety.'],
    [['--maxcost', '3'], 'maxcost'],
    [['parse'], 'parse'],
  ])('refuse %j', (args, message) => {
    expect(() => read(...args)).toThrow(message);
  });
});
