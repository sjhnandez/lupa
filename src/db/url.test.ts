import { describe, expect, it } from 'vitest';

import { databaseUrl, LOCAL_DATABASE_URL } from './url';

const POOLED = 'postgres://app@pooled.example/db';
const DIRECT = 'postgres://app@direct.example/db';

describe('databaseUrl', () => {
  it('uses DATABASE_URL for the app and DATABASE_URL_UNPOOLED for migrations', () => {
    const env = { DATABASE_URL: POOLED, DATABASE_URL_UNPOOLED: DIRECT };
    expect(databaseUrl('pooled', env)).toBe(POOLED);
    expect(databaseUrl('unpooled', env)).toBe(DIRECT);
  });

  it('falls back to DATABASE_URL for migrations when there is no unpooled one', () => {
    expect(databaseUrl('unpooled', { DATABASE_URL: POOLED })).toBe(POOLED);
  });

  it('uses the local Docker database when nothing is set off Vercel', () => {
    expect(databaseUrl('pooled', {})).toBe(LOCAL_DATABASE_URL);
    expect(databaseUrl('unpooled', { DATABASE_URL: '' })).toBe(LOCAL_DATABASE_URL);
  });

  it('refuses to fall back on Vercel', () => {
    expect(() => databaseUrl('pooled', { VERCEL: '1' })).toThrow(/DATABASE_URL is not set/);
    expect(() => databaseUrl('unpooled', { VERCEL: '1' })).toThrow(/DATABASE_URL_UNPOOLED/);
  });
});
