import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { examples } from '../data/examples.ts';

import { aiMarks } from './ai-marks.ts';
import { withFilters, withView } from './edit-spec.ts';
import type { QuerySpec } from './spec.ts';

const TODAY = '2026-11-18';
const ctx = { today: TODAY, weekStart: 'sun' } as const;

const asked: QuerySpec = {
  v: 1,
  filters: {
    period: { type: 'relative', unit: 'month', offset: -1 },
    categories: { include: ['food'], exclude: ['coffee'] },
    direction: 'out',
  },
  view: { kind: 'breakdown', metric: 'sum', by: 'merchant', limit: 5 },
};
const marks = (shown: QuerySpec, fromAi: QuerySpec | null = asked) => [...aiMarks(fromAi, shown)];

describe('aiMarks', () => {
  it('marks nothing until a question is answered', () => {
    expect(marks(asked, null)).toEqual([]);
  });

  it('marks what the query sets, and only that', () => {
    expect(marks(asked)).toEqual([
      'period',
      'categories',
      'categoriesExcept',
      'direction',
      'view',
      'metric',
      'limit',
      'by',
    ]);
  });

  it('clears the mark of an edited control, and brings it back with its value', () => {
    const edited = withFilters(asked, { direction: 'in' });
    expect(marks(edited)).toEqual(marks(asked).filter((part) => part !== 'direction'));
    expect(marks(withFilters(edited, { direction: 'out' }))).toEqual(marks(asked));
  });

  it('tells what a filter includes from what it leaves out', () => {
    const edited = withFilters(asked, { categories: { include: ['food'] } });
    expect(marks(edited)).toContain('categories');
    expect(marks(edited)).not.toContain('categoriesExcept');
  });

  it("doesn't mark a filter that was added or taken away", () => {
    const added = withFilters(asked, { accounts: ['us_checking'] });
    expect(marks(added)).not.toContain('accounts');
    expect(marks(withFilters(asked, { period: undefined }))).not.toContain('period');
  });

  it('clears the controls of a view that was left, also those the next one shares', () => {
    const other = withView(asked, 'compare', ctx, new Set());
    expect(other.view).toMatchObject({ metric: 'sum', by: 'merchant' });
    expect(marks(other)).toEqual(['period', 'categories', 'categoriesExcept', 'direction']);
  });

  it('marks every part of every example', async () => {
    await fc.assert(
      fc.property(fc.constantFrom(...examples('us', 'en', TODAY)), ({ spec }) => {
        const { categories, merchants, ...others } = spec.filters;
        const parts = [categories, merchants].flatMap((list) => Object.keys(list ?? {}));
        // `kind` is counted as the view itself.
        const count = Object.keys(others).length + parts.length + Object.keys(spec.view).length;
        expect(marks(spec, spec)).toHaveLength(count);
      }),
    );
  });
});
