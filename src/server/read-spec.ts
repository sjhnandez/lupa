import { decodeSpecText } from '@/core/encode';
import type { QuerySpec } from '@/core/spec';
import { validateSpec } from '@/core/validate';
import { specCatalog, type DatasetId } from '@/data/catalog';

import type { Problem } from './respond';

const UNREADABLE = {
  too_large: 'The spec is over the size limit.',
  invalid_spec: 'The spec is not base64url-encoded JSON.',
};

/** The spec in `s`, encoded as in the explorer's URL, once it is valid for the dataset (plan 7.7). */
export function readSpec(
  s: string,
  datasetId: DatasetId,
): { ok: true; spec: QuerySpec } | { ok: false; problems: readonly Problem[] } {
  const decoded = decodeSpecText(s);
  if (!decoded.ok) {
    const { code } = decoded;
    return { ok: false, problems: [{ code, path: '', message: UNREADABLE[code] }] };
  }
  const valid = validateSpec(decoded.value, specCatalog(datasetId));
  return valid.ok ? valid : { ok: false, problems: valid.errors };
}
