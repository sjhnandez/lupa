import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { DatasetParam, readParams } from './params';

const Schema = z.object({ ds: DatasetParam, n: z.string().max(3).default('0') });
const read = (search: string) =>
  readParams(new Request(`https://lupa.example/api/x${search}`), Schema);

describe('readParams', () => {
  it('reads the parameters the schema names, and fills in defaults', () => {
    expect(read('?ds=co&n=12')).toEqual({ ok: true, params: { ds: 'co', n: '12' } });
    expect(read('?ds=us')).toEqual({ ok: true, params: { ds: 'us', n: '0' } });
  });

  it('decodes escapes', () => {
    expect(read('?ds=us&n=%C3%B1+x')).toMatchObject({ params: { n: 'ñ x' } });
  });

  it('ignores other parameters, and all but the first of a repeated one', () => {
    expect(read('?utm=1&ds=us&ds=mx')).toEqual({ ok: true, params: { ds: 'us', n: '0' } });
  });

  it('reports every bad parameter by name', () => {
    const result = read('?n=12345');
    if (result.ok) throw new Error('accepted');
    expect(result.problems.map((p) => [p.code, p.path])).toEqual([
      ['invalid_request', 'ds'],
      ['invalid_request', 'n'],
    ]);
    expect(result.problems.every((p) => p.message.length > 0)).toBe(true);
  });
});
