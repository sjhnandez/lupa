import { describe, expect, it } from 'vitest';

import { caughtByNoTest } from './mutation-lib';

const mutant = (line: number, status: string, statusReason?: string) => ({
  status,
  ...(statusReason && { statusReason }),
  location: { start: { line, column: 1 }, end: { line, column: 2 } },
});

describe('caughtByNoTest', () => {
  it('finds the mutants that a failed set-up counts as caught', () => {
    const files = {
      'src/server/ask.ts': {
        mutants: [
          mutant(3, 'Killed', 'expected 1 to be 2 // Object.is equality'),
          mutant(4, 'Killed', 'Postgres did not start.'),
          mutant(5, 'Killed', 'Hook timed out in 120000ms.\nIf this is a long-running hook, …'),
          mutant(6, 'Killed', 'Test timed out in 30000ms.'),
          mutant(7, 'Survived'),
        ],
      },
      'src/server/usage.ts': { mutants: [mutant(8, 'Timeout')] },
    };
    expect(caughtByNoTest({ files })).toEqual(['src/server/ask.ts:4', 'src/server/ask.ts:5']);
    expect(caughtByNoTest({ files: {} })).toEqual([]);
  });

  it('refuses a report of another shape', () => {
    expect(() => caughtByNoTest({ mutants: [] })).toThrow();
  });
});
