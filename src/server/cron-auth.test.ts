import { describe, expect, it } from 'vitest';

import { isCronAuthorized, MIN_SECRET_LENGTH } from './cron-auth';

const SECRET = 'a-cron-secret-of-32-characters!!';

describe('isCronAuthorized', () => {
  it('accepts exactly "Bearer <secret>"', () => {
    expect(isCronAuthorized(`Bearer ${SECRET}`, SECRET)).toBe(true);
  });

  it.each([
    ['no header', null],
    ['an empty header', ''],
    ['the bare secret', SECRET],
    ['another scheme', `Basic ${SECRET}`],
    ['a lower-case scheme', `bearer ${SECRET}`],
    ['a wrong secret', `Bearer ${SECRET.slice(0, -1)}x`],
    ['a prefix of the secret', `Bearer ${SECRET.slice(0, -1)}`],
    ['extra text', `Bearer ${SECRET} `],
    ['two spaces', `Bearer  ${SECRET}`],
  ])('rejects %s', (_, header) => {
    expect(isCronAuthorized(header, SECRET)).toBe(false);
  });

  it('fails closed when no secret is configured', () => {
    expect(isCronAuthorized('Bearer ', undefined)).toBe(false);
    expect(isCronAuthorized('Bearer undefined', undefined)).toBe(false);
    expect(isCronAuthorized('Bearer ', '')).toBe(false);
  });

  it(`treats a secret shorter than ${String(MIN_SECRET_LENGTH)} characters as missing`, () => {
    const short = 'x'.repeat(MIN_SECRET_LENGTH - 1);
    expect(isCronAuthorized(`Bearer ${short}`, short)).toBe(false);
    const enough = 'x'.repeat(MIN_SECRET_LENGTH);
    expect(isCronAuthorized(`Bearer ${enough}`, enough)).toBe(true);
  });
});
