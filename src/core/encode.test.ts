import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { CATALOGS, CATEGORIES } from '@/data/catalog';

import { querySpecArb } from '../../test/helpers/spec-arbitrary';

import { canonicalJson, decodeSpecText, encodeSpec, hashSpec, MAX_SPEC_BYTES } from './encode';
import type { QuerySpec } from './spec';
import { decodeSpec } from './validate';

const arb = querySpecArb({
  categories: CATEGORIES.map((c) => c.id),
  merchants: CATALOGS.us.merchants.map((m) => m.id),
  accounts: CATALOGS.us.accounts.map((a) => a.id),
});

/** The same object with its keys in reverse order at every level. */
function reversed(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(reversed);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .reverse()
        .map(([k, v]) => [k, reversed(v)]),
    );
  }
  return value;
}

const toBase64Url = (text: string) =>
  btoa(String.fromCharCode(...new TextEncoder().encode(text)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

describe('encodeSpec / decodeSpec (plan 7.3)', () => {
  it('round-trips any valid spec through URL-safe text', async () => {
    await fc.assert(
      fc.property(arb, (spec) => {
        const text = encodeSpec(spec);
        expect(text).toMatch(/^[A-Za-z0-9_-]+$/);
        expect(decodeSpec(text)).toEqual(spec);
      }),
      { numRuns: 500 },
    );
  });

  it('gives the same text whatever the key order', async () => {
    await fc.assert(
      fc.property(arb, (spec) => {
        expect(encodeSpec(reversed(spec) as QuerySpec)).toBe(encodeSpec(spec));
      }),
    );
  });

  it('keeps non-ASCII text intact', () => {
    const spec: QuerySpec = {
      v: 1,
      filters: { text: 'Peluquería “Ñoño” 🦊' },
      view: { kind: 'list' },
    };
    expect(decodeSpec(encodeSpec(spec))).toEqual(spec);
  });

  it.each([
    ['not base64url', 'a+b/c='],
    ['an impossible length', 'abcde'],
    ['not JSON', toBase64Url('{"v":1,')],
    ['not UTF-8', 'gA'],
    ['JSON that is not a spec', toBase64Url('{"v":1,"filters":{},"view":{"kind":"pie"}}')],
    [
      'a spec with an unknown key',
      toBase64Url('{"v":1,"filters":{},"view":{"kind":"list"},"x":1}'),
    ],
    [
      'too long',
      toBase64Url(
        JSON.stringify({
          v: 1,
          filters: { text: 'x' },
          view: { kind: 'list' },
          pad: 'y'.repeat(MAX_SPEC_BYTES),
        }),
      ),
    ],
    ['empty', ''],
  ])('returns null for %s', (_, text) => {
    expect(decodeSpec(text)).toBeNull();
  });

  it('accepts a spec right up to the size limit, and refuses one byte more', () => {
    const json = (pad: number) =>
      `{"filters":{"text":"x"},"v":1,"view":{"kind":"list"}${' '.repeat(pad)}}`;
    const fits = json(MAX_SPEC_BYTES - json(0).length);
    expect(new TextEncoder().encode(fits).length).toBe(MAX_SPEC_BYTES);
    expect(decodeSpec(toBase64Url(fits))).not.toBeNull();
    expect(decodeSpec(toBase64Url(json(MAX_SPEC_BYTES - json(0).length + 1)))).toBeNull();
  });
});

describe('decodeSpecText', () => {
  it('hands over any JSON, leaving the schema to validateSpec', () => {
    const value = { v: 2, filters: 'none', extra: ['ñ', null] };
    expect(decodeSpecText(toBase64Url(JSON.stringify(value)))).toEqual({ ok: true, value });
  });

  it.each([
    ['not base64url', 'a+b/c='],
    ['an impossible length', 'abcde'],
    ['not JSON', toBase64Url('{"v":1,')],
    ['not UTF-8', 'gA'],
    ['a string that is not UTF-8', 'Iv8i'],
    ['empty', ''],
  ])('says invalid_spec for %s', (_, text) => {
    expect(decodeSpecText(text)).toEqual({ ok: false, code: 'invalid_spec' });
  });

  it('says too_large from one byte over the limit, before reading the text', () => {
    const text = (bytes: number) => toBase64Url(`"${'x'.repeat(bytes - 2)}"`);
    expect(decodeSpecText(text(MAX_SPEC_BYTES))).toMatchObject({ ok: true });
    expect(decodeSpecText(text(MAX_SPEC_BYTES + 1))).toEqual({ ok: false, code: 'too_large' });
    expect(decodeSpecText('*'.repeat(MAX_SPEC_BYTES * 2))).toEqual({
      ok: false,
      code: 'too_large',
    });
  });
});

describe('canonicalJson', () => {
  it('sorts keys at every level and drops undefined values, keeping array order', () => {
    expect(canonicalJson({ b: 1, a: { d: undefined, c: [3, 1, { z: 1, y: 2 }] } })).toBe(
      '{"a":{"c":[3,1,{"y":2,"z":1}]},"b":1}',
    );
  });

  it('sorts many keys given in reverse, and keeps null values', () => {
    expect(canonicalJson({ e: 5, d: null, c: 3, b: [null], a: 1 })).toBe(
      '{"a":1,"b":[null],"c":3,"d":null,"e":5}',
    );
  });
});

describe('hashSpec', () => {
  it('is a SHA-256 hex digest of the canonical JSON', async () => {
    const spec: QuerySpec = { v: 1, filters: {}, view: { kind: 'list' } };
    const digest = await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(canonicalJson(spec)),
    );
    const hex = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
    await expect(hashSpec(spec)).resolves.toBe(hex);
    await expect(hashSpec(spec)).resolves.toMatch(/^[0-9a-f]{64}$/);
  });

  it('is stable under key order and differs between specs', async () => {
    await fc.assert(
      fc.property(arb, arb, async (a, b) => {
        await expect(hashSpec(reversed(a) as QuerySpec)).resolves.toBe(await hashSpec(a));
        if (canonicalJson(a) !== canonicalJson(b)) {
          expect(await hashSpec(a)).not.toBe(await hashSpec(b));
        }
      }),
      { numRuns: 100 },
    );
  });
});
