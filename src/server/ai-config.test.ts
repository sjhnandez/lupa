import { describe, expect, it } from 'vitest';

import { aiConfig } from './ai-config';

describe('aiConfig', () => {
  it('is off, with the limits of the plan, when nothing is set', () => {
    expect(aiConfig({})).toEqual({
      enabled: false,
      models: { ask: 'claude-opus-5-5', explain: 'claude-opus-5-5' },
      caps: { dayUsd: 0.5, monthUsd: 5 },
    });
  });

  it('reads what is set', () => {
    expect(
      aiConfig({
        AI_ENABLED: 'true',
        AI_MODEL_PARSE: 'claude-haiku-5-5',
        AI_MODEL_EXPLAIN: 'claude-sonnet-5-5',
        AI_BUDGET_DAILY_USD: '0.25',
        AI_BUDGET_MONTHLY_USD: '12',
      }),
    ).toEqual({
      enabled: true,
      models: { ask: 'claude-haiku-5-5', explain: 'claude-sonnet-5-5' },
      caps: { dayUsd: 0.25, monthUsd: 12 },
    });
  });

  it.each(['', 'false', 'TRUE', '1', 'true '])('stays off for AI_ENABLED=%j', (AI_ENABLED) => {
    expect(aiConfig({ AI_ENABLED }).enabled).toBe(false);
  });

  it('takes an empty variable as one that is not set, and 0 as 0', () => {
    expect(aiConfig({ AI_BUDGET_DAILY_USD: '', AI_MODEL_PARSE: '' })).toEqual(aiConfig({}));
    expect(aiConfig({ AI_BUDGET_DAILY_USD: '0' }).caps.dayUsd).toBe(0);
  });

  it.each([
    ['AI_BUDGET_DAILY_USD', '-1'],
    ['AI_BUDGET_DAILY_USD', '0,50'],
    ['AI_BUDGET_MONTHLY_USD', '$5'],
    ['AI_BUDGET_MONTHLY_USD', 'Infinity'],
    ['AI_BUDGET_MONTHLY_USD', '5e3'],
    ['AI_MODEL_PARSE', 'claude-opus-4-8'],
    ['AI_MODEL_EXPLAIN', 'toString'],
  ])('refuses %s=%s, naming the variable', (name, value) => {
    expect(() => aiConfig({ [name]: value })).toThrow(`${name} is not `);
  });
});
