import { describe, expect, it } from 'vitest';

import { EvalReportSchema } from '@/server/eval-report';

import { recommend } from '../../evals/recommend';

import { comparison } from './eval-report';

describe('the made-up report', () => {
  it('is one that the runner could have written', () => {
    expect(EvalReportSchema.parse(comparison)).toEqual(comparison);
    expect(recommend(comparison)).toEqual(comparison.recommended);
  });
});
