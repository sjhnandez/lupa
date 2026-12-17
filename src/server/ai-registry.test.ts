import { describe, expect, it, vi } from 'vitest';

import type { AiModule } from '@/ai-contract/types';

import { aiStatus, registeredAi } from './ai-registry';

const real: AiModule = {
  version: '2026-12-20.1',
  parse: () => Promise.reject(new Error('not called')),
  // eslint-disable-next-line @typescript-eslint/require-await -- never called
  async *explain() {
    throw new Error('not called');
  },
};
const createReal = () => vi.fn(() => real);

describe('registeredAi', () => {
  it('gives the fake when asked for it, without a key', () => {
    for (const env of [{ AI_IMPL: 'fake' }, { AI_IMPL: 'fake', VERCEL_ENV: 'preview' }]) {
      const create = createReal();
      const registered = registeredAi(env, create);
      expect('ai' in registered && registered.ai.version).toMatch(/^fake/);
      expect(create).not.toHaveBeenCalled();
    }
  });

  it("gives the maintainer's module with its key otherwise", () => {
    for (const env of [{}, { AI_IMPL: 'real' }, { VERCEL_ENV: 'production' }]) {
      const create = createReal();
      expect(registeredAi({ ...env, ANTHROPIC_API_KEY: 'a-key' }, create)).toEqual({ ai: real });
      expect(create).toHaveBeenCalledExactlyOnceWith({ apiKey: 'a-key' });
    }
  });

  it('has none without a key', () => {
    for (const ANTHROPIC_API_KEY of [undefined, '']) {
      const create = createReal();
      expect(registeredAi({ ANTHROPIC_API_KEY }, create)).toEqual({ off: 'no_key' });
      expect(create).not.toHaveBeenCalled();
    }
  });

  it('never serves a fake in production, whoever asks for it', () => {
    const production = { VERCEL_ENV: 'production', ANTHROPIC_API_KEY: 'a-key' };
    expect(registeredAi({ ...production, AI_IMPL: 'fake' }, createReal())).toEqual({ off: 'fake' });
    // A module that is still the stub.
    const stub = () => ({ ...real, version: 'fake-1' });
    expect(registeredAi(production, stub)).toEqual({ off: 'fake' });
    expect(registeredAi({ ...production, VERCEL_ENV: 'preview' }, stub)).toHaveProperty('ai');
  });
});

it('switches the AI off when the module cannot be created, and says why in the log', () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const broken = () => {
    throw new Error('no prompt file');
  };
  expect(registeredAi({ ANTHROPIC_API_KEY: 'a-key' }, broken)).toEqual({ off: 'failed' });
  expect(log).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('no prompt file'));
  expect(String(log.mock.calls[0])).not.toContain('a-key');
  log.mockRestore();
});

describe('aiStatus', () => {
  it.each([
    ['the fake, locally or in CI', { AI_IMPL: 'fake' }, 'fake', true],
    ['the fake on production', { AI_IMPL: 'fake', VERCEL_ENV: 'production' }, 'fake', false],
    ['the real one with a key', { AI_IMPL: 'real', ANTHROPIC_API_KEY: 'k' }, 'real', true],
    ['the real one without a key', { AI_IMPL: 'real' }, 'real', false],
    ['nothing at all', {}, 'real', false],
  ])('reads %s', (_, env, implementation, configured) => {
    const status = aiStatus(registeredAi(env, createReal()), env);
    expect(status).toEqual({ implementation, configured, enabled: false });
  });

  it('says whether the kill switch lets it answer', () => {
    const env = { AI_IMPL: 'fake', AI_ENABLED: 'true' };
    expect(aiStatus(registeredAi(env), env).enabled).toBe(true);
  });

  it('never repeats the key', () => {
    const env = { AI_IMPL: 'real', ANTHROPIC_API_KEY: 'a-secret-value' };
    const status = aiStatus(registeredAi(env, createReal()), env);
    expect(JSON.stringify(status)).not.toContain('a-secret-value');
  });
});
