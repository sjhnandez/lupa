import { QuerySpecSchema, type QuerySpec } from './spec.ts';

/**
 * Spec encodings (plan 7.3): `encodeSpec`/`decodeSpec` put a spec in the URL as base64url JSON,
 * and `hashSpec` gives cache keys. Both use canonical JSON, so the same spec gives the same text
 * whatever the order of its keys. Runs in the browser and in Node (TextEncoder, btoa, Web Crypto).
 */

/** /api/query refuses larger specs (plan 7.7); decoding refuses them too. */
export const MAX_SPEC_BYTES = 4096;

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return Object.fromEntries(entries.map(([k, v]) => [k, sortKeys(v)]));
  }
  return value;
}

/** JSON with keys sorted at every level and undefined values dropped. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(sortKeys(value));
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]*$/.test(text) || text.length % 4 === 1) return null;
  const base64 =
    text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (text.length % 4)) % 4);
  return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
}

export function encodeSpec(spec: QuerySpec): string {
  return toBase64Url(new TextEncoder().encode(canonicalJson(spec)));
}

export type DecodedText =
  { ok: true; value: unknown } | { ok: false; code: 'too_large' | 'invalid_spec' };

/**
 * The JSON in a URL parameter, not yet checked against the schema, so that a caller that reports
 * problems (/api/query) can hand it to validateSpec. Fails when it is over MAX_SPEC_BYTES, not
 * base64url, or not UTF-8 JSON.
 */
export function decodeSpecText(text: string): DecodedText {
  if (text.length > Math.ceil((MAX_SPEC_BYTES * 4) / 3)) return { ok: false, code: 'too_large' };
  const bytes = fromBase64Url(text);
  if (bytes === null) return { ok: false, code: 'invalid_spec' };
  try {
    return { ok: true, value: JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) };
  } catch {
    return { ok: false, code: 'invalid_spec' };
  }
}

/**
 * The spec in a URL parameter, or null when it isn't one: not decodable, or not matching the
 * schema. Catalog checks are validateSpec's job.
 */
export function decodeSpec(text: string): QuerySpec | null {
  const decoded = decodeSpecText(text);
  if (!decoded.ok) return null;
  const parsed = QuerySpecSchema.safeParse(decoded.value);
  return parsed.success ? parsed.data : null;
}

/** SHA-256 of the canonical JSON, in hex: equal for equal specs, whatever their key order. */
export async function hashSpec(spec: QuerySpec): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(canonicalJson(spec)),
  );
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
