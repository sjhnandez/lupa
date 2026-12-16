import { describe, expect, it } from 'vitest';

import { datasetFrom } from './datasets';

describe('datasetFrom', () => {
  it.each([
    ['us', 'es', 'us'],
    ['co', 'en', 'co'],
    [null, 'en', 'us'],
    [null, 'es', 'co'],
    [undefined, 'es', 'co'],
    ['', 'es', 'co'],
    ['mx', 'en', 'us'],
    ['US', 'es', 'co'],
    ['toString', 'en', 'us'],
  ] as const)('reads %j in %s as %s', (param, locale, dataset) => {
    expect(datasetFrom(param, locale)).toBe(dataset);
  });
});
