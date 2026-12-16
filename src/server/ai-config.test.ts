import { describe, expect, it } from 'vitest';

import { aiConfig } from './ai-config';

describe('aiConfig', () => {
  it.each([
    ['the fake, locally or in CI', { AI_IMPL: 'fake' }, 'fake', true],
    ['the fake on a preview', { AI_IMPL: 'fake', VERCEL_ENV: 'preview' }, 'fake', true],
    ['the fake on production', { AI_IMPL: 'fake', VERCEL_ENV: 'production' }, 'fake', false],
    ['the real one with a key', { AI_IMPL: 'real', ANTHROPIC_API_KEY: 'k' }, 'real', true],
    ['the real one without a key', { AI_IMPL: 'real' }, 'real', false],
    ['the real one with an empty key', { AI_IMPL: 'real', ANTHROPIC_API_KEY: '' }, 'real', false],
    ['nothing at all', {}, 'real', false],
  ])('reads %s', (_, env, implementation, configured) => {
    expect(aiConfig(env)).toEqual({ implementation, configured });
  });

  it('never repeats the key', () => {
    const config = aiConfig({ AI_IMPL: 'real', ANTHROPIC_API_KEY: 'a-secret-value' });
    expect(JSON.stringify(config)).not.toContain('a-secret-value');
  });
});
