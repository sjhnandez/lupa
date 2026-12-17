import { describe, expect, it } from 'vitest';

import { execute } from '@/core/engine';
import { cleanQuestion, normalizeQuestion } from '@/core/question';
import type { EngineResult } from '@/core/query';
import { validateSpec } from '@/core/validate';
import { DATASET_IDS, queryContext, specCatalog } from '@/data/catalog';

import { generated } from '../../test/helpers/answers';

import { EXAMPLE_IDS, examples } from './examples';

const LOCALES = ['en', 'es'] as const;
const all = (today: string) =>
  DATASET_IDS.flatMap((id) => LOCALES.flatMap((locale) => examples(id, locale, today)));

const count = (result: EngineResult): number =>
  result.kind === 'breakdown'
    ? result.items.length
    : result.kind === 'trend'
      ? result.buckets.filter((bucket) => bucket.count > 0).length
      : result.kind === 'compare'
        ? Math.min(result.total.current.count, result.total.previous.count)
        : result.count;

describe('the example questions', () => {
  it('are twelve for each dataset in each language, all valid and all different', () => {
    const today = all('2026-11-18');
    expect(today).toHaveLength(48);
    for (const { datasetId, question, spec } of today) {
      expect(validateSpec(spec, specCatalog(datasetId))).toMatchObject({ ok: true });
      expect(cleanQuestion(question)).toBe(question);
    }
    for (const id of DATASET_IDS) {
      const questions = today
        .filter((example) => example.datasetId === id)
        .map((example) => normalizeQuestion(example.question));
      expect(new Set(questions).size).toBe(24);
    }
  });

  it('ask the same in both languages', () => {
    for (const id of DATASET_IDS) {
      const [en, es] = LOCALES.map((locale) =>
        examples(id, locale, '2026-11-18').map(({ spec }) => spec),
      );
      expect(en).toEqual(es);
    }
  });

  it.each([
    ['2026-11-18', '2026-08-01'],
    ['2026-08-01', '2026-08-01'],
    ['2026-07-31', '2025-08-01'],
    ['2027-01-08', '2026-08-01'],
  ])('on %s, "since August" is since %s', (today, from) => {
    const [ride] = all(today).filter(({ id }) => id === 'rides-since-august');
    expect(ride?.spec.filters.period).toEqual({ type: 'range', from });
  });

  // The demo's data moves with the date. Early in a month or a year there is less of it.
  it.each(['2026-11-18', '2027-02-20', '2027-03-15', '2027-07-31'])(
    'all have something to show on %s',
    (today) => {
      for (const id of DATASET_IDS) {
        const ctx = queryContext(id, today, 'en');
        const found = examples(id, 'en', today).map((example) => ({
          id: example.id,
          count: count(execute(example.spec, ctx, generated(id, today))),
        }));
        expect(found.filter((example) => example.count === 0)).toEqual([]);
        expect(found.map((example) => example.id)).toEqual([...EXAMPLE_IDS]);
      }
    },
  );
});
