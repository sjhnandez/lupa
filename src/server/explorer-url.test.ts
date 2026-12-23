import { describe, expect, it } from 'vitest';

import { encodeSpec } from '@/core/encode';
import type { QuerySpec } from '@/core/spec';

import { readExplorerUrl } from './explorer-url';

const spec = (filters: QuerySpec['filters'] = {}): QuerySpec => ({
  v: 1,
  filters,
  view: { kind: 'list' },
});
const base64Url = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

describe('readExplorerUrl', () => {
  it('means the default view of the language when empty', () => {
    const empty = { spec: null, question: null, page: 0, corrected: null };
    expect(readExplorerUrl({}, 'en')).toEqual({ datasetId: 'us', ...empty });
    expect(readExplorerUrl({}, 'es')).toEqual({ datasetId: 'co', ...empty });
  });

  it('reads the dataset, the query and the question', () => {
    const asked = spec({ merchants: { include: ['co_exito'] } });
    expect(
      readExplorerUrl({ ds: 'co', s: encodeSpec(asked), q: ' ¿Cuánto en el Éxito? ' }, 'en'),
    ).toEqual({
      datasetId: 'co',
      spec: asked,
      question: '¿Cuánto en el Éxito?',
      page: 0,
      corrected: null,
    });
  });

  it.each<[string, Record<string, string>, string]>([
    ['a dataset that does not exist', { ds: 'mx' }, ''],
    ['a query that is not base64url', { ds: 'us', s: '***' }, 'ds=us'],
    ['a query that is not a spec', { s: base64Url({ v: 1 }), q: 'hi' }, 'q=hi'],
    ['a view that does not exist', { s: base64Url({ ...spec(), view: { kind: 'pie' } }) }, ''],
    [
      "another dataset's merchant",
      { ds: 'us', s: encodeSpec(spec({ merchants: { include: ['co_exito'] } })) },
      'ds=us',
    ],
    ['an empty query', { s: '', utm: 'x' }, 'utm=x'],
    ['a question of spaces', { q: '  ' }, ''],
    ['two of them at once', { ds: 'mx', q: '  ', utm: 'x' }, 'utm=x'],
    ['a question over 300 characters', { ds: 'co', q: 'x'.repeat(301) }, 'ds=co'],
  ])('drops %s and keeps the rest', (_, params, corrected) => {
    const url = readExplorerUrl(params, 'en');
    expect(url.corrected).toBe(corrected);
    // What is left is valid, so the redirect can't loop.
    const again = readExplorerUrl(Object.fromEntries(new URLSearchParams(corrected)), 'en');
    expect(again).toEqual({ ...url, corrected: null });
  });

  it('checks the query against the dataset on screen, chosen or not', () => {
    const s = encodeSpec(spec({ merchants: { include: ['co_exito'] } }));
    expect(readExplorerUrl({ s }, 'es')).toMatchObject({ datasetId: 'co', corrected: null });
    expect(readExplorerUrl({ s }, 'en')).toMatchObject({ datasetId: 'us', corrected: '' });
  });

  it('counts pages from 1 in the URL and from 0 in the code', () => {
    expect(readExplorerUrl({ page: '1' }, 'en')).toMatchObject({ page: 0, corrected: null });
    expect(readExplorerUrl({ page: '3' }, 'en')).toMatchObject({ page: 2, corrected: null });
    expect(readExplorerUrl({ page: '1001' }, 'en')).toMatchObject({ page: 1000, corrected: null });
  });

  it.each(['0', '-1', '1.5', 'two', '1002', '01', ''])('drops page %j', (page) => {
    expect(readExplorerUrl({ ds: 'co', page }, 'en')).toMatchObject({
      page: 0,
      corrected: 'ds=co',
    });
  });

  it('keeps every value of a repeated parameter it does not know', () => {
    expect(readExplorerUrl({ ds: 'mx', tag: ['a', 'b'] }, 'en').corrected).toBe('tag=a&tag=b');
  });
});
