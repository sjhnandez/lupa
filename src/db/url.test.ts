import { describe, expect, it } from 'vitest';

import { databaseHost, databaseUrl, LOCAL_DATABASE_URL } from './url';

const POOLED = 'postgres://app@pooled.example/db';
const DIRECT = 'postgres://app@direct.example/db';

describe('databaseUrl', () => {
  it('uses DATABASE_URL for the app and DATABASE_URL_UNPOOLED for migrations', () => {
    const env = { DATABASE_URL: POOLED, DATABASE_URL_UNPOOLED: DIRECT };
    expect(databaseUrl('pooled', env)).toBe(POOLED);
    expect(databaseUrl('unpooled', env)).toBe(DIRECT);
    expect(databaseUrl('pooled', { ...env, VERCEL: '1' })).toBe(POOLED);
    expect(databaseUrl('unpooled', { ...env, VERCEL: '1' })).toBe(DIRECT);
  });

  it('off Vercel, falls back to DATABASE_URL for migrations when there is no unpooled one', () => {
    expect(databaseUrl('unpooled', { DATABASE_URL: POOLED })).toBe(POOLED);
  });

  it('off Vercel, uses the local Docker database when nothing is set', () => {
    expect(databaseUrl('pooled', {})).toBe(LOCAL_DATABASE_URL);
    expect(databaseUrl('unpooled', { DATABASE_URL: '' })).toBe(LOCAL_DATABASE_URL);
    expect(databaseUrl('pooled', { DATABASE_URL_UNPOOLED: DIRECT })).toBe(LOCAL_DATABASE_URL);
  });

  it('on Vercel, never falls back', () => {
    expect(() => databaseUrl('pooled', { VERCEL: '1' })).toThrow(/^DATABASE_URL is not set/);
    expect(() => databaseUrl('pooled', { VERCEL: '1', DATABASE_URL_UNPOOLED: DIRECT })).toThrow(
      /^DATABASE_URL is not set/,
    );
    expect(() => databaseUrl('unpooled', { VERCEL: '1' })).toThrow(
      /^DATABASE_URL_UNPOOLED is not set/,
    );
    expect(() => databaseUrl('unpooled', { VERCEL: '1', DATABASE_URL: POOLED })).toThrow(
      /^DATABASE_URL_UNPOOLED is not set/,
    );
  });
});

describe('databaseHost', () => {
  it("gives a Neon branch's pooled and direct URLs the same host", () => {
    const pooled =
      'postgres://u:p@ep-quiet-sun-a1b2c3-pooler.us-east-1.aws.neon.tech/db?sslmode=require';
    const direct = 'postgres://u:p@ep-quiet-sun-a1b2c3.us-east-1.aws.neon.tech/db?sslmode=require';
    expect(databaseHost(pooled)).toBe('ep-quiet-sun-a1b2c3.us-east-1.aws.neon.tech');
    expect(databaseHost(direct)).toBe('ep-quiet-sun-a1b2c3.us-east-1.aws.neon.tech');
  });

  it('tells two branches apart', () => {
    expect(databaseHost('postgres://u@ep-a-1.us-east-1.aws.neon.tech/db')).not.toBe(
      databaseHost('postgres://u@ep-b-2.us-east-1.aws.neon.tech/db'),
    );
  });

  it('ignores case, credentials, port and database', () => {
    expect(databaseHost('postgres://u:secret@LocalHost:5433/other')).toBe('localhost');
  });
});
