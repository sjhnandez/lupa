import { describe, expect, it } from 'vitest';

import { DATASET_IDS, periodContext, specCatalog } from '@/data/catalog';

import { addDays } from './dates';
import { defaultSpec } from './default-spec';
import { coveredRange } from './query';
import { validateSpec } from './validate';

describe('defaultSpec', () => {
  it('opens on this month, and on last month on the 1st', () => {
    expect(defaultSpec('2026-12-16').filters.period).toMatchObject({ offset: 0, toDate: true });
    expect(defaultSpec('2026-12-02').filters.period).toMatchObject({ offset: 0 });
    expect(defaultSpec('2026-12-01').filters.period).toMatchObject({ offset: -1 });
  });

  it('is valid and has days with data on every day of a year', () => {
    for (const id of DATASET_IDS) {
      for (let i = 0; i < 366; i += 1) {
        const today = addDays('2026-01-01', i);
        const spec = defaultSpec(today);
        expect(validateSpec(spec, specCatalog(id)).ok).toBe(true);
        expect(coveredRange(spec.filters.period, periodContext(id, today)), today).not.toBeNull();
      }
    }
  });
});
