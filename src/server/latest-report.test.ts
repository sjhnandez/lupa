import { expect, it } from 'vitest';

import { latestReport } from './latest-report';

it('reads the committed report, which has something to show', () => {
  const { parse, explain } = latestReport();
  expect(parse.length + explain.length).toBeGreaterThan(0);
});
