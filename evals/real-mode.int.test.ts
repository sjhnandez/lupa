import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, it } from 'vitest';

import { lastReport, main } from '../scripts/eval-lib';
import { readOptions } from '../scripts/eval-options';

import { oracleAi } from './oracle';

/**
 * `pnpm eval --impl real` with the oracle in the place of src/ai/: everything but the API. The merchants are
 * looked up in Postgres, the report is written without asking for it, and it recommends a model.
 */
it('runs the real mode on Postgres and writes a report that recommends', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'lupa-evals-'));
  const printed: string[] = [];
  const searched: string[] = [];
  try {
    const options = readOptions(
      ['--impl', 'real', '--split', 'test', '--models', 'claude-opus-5-5,claude-haiku-5-5'],
      [],
      () => false,
    );
    const code = await main(options, {
      folder,
      print: (text) => void printed.push(text),
      load: ({ parse }) => {
        const oracle = oracleAi(parse);
        return {
          ...oracle,
          version: 'stand-in',
          parse: (input, opts) => {
            const tools: typeof input.tools = {
              findMerchants: async (query, limit) => {
                const found = await input.tools.findMerchants(query, limit);
                // Only Postgres scores by trigrams; the search in memory gives 1, 0.75 or 0.5.
                searched.push(...found.map(({ score }) => String(score)));
                return found;
              },
            };
            return oracle.parse({ ...input, tools }, opts);
          },
        };
      },
    });
    expect(code, printed.join('\n')).toBe(0);
    expect(searched.some((score) => !['1', '0.75', '0.5'].includes(score))).toBe(true);

    const report = await lastReport(folder);
    expect(readdirSync(folder)).toHaveLength(3);
    expect(report).toMatchObject({ impl: 'real', aiVersion: 'stand-in', runs: 3, complete: true });
    expect(report?.parse[0]?.test?.score).toEqual({
      cases: 40,
      runs: 120,
      passedCases: 40,
      passedRuns: 120,
    });
    expect(report?.recommended).toEqual({
      parse: { model: 'claude-opus-5-5', qualifies: true },
      explain: { model: 'claude-opus-5-5', qualifies: true },
    });
    expect(printed.at(-2)).toContain('### Launch gate');
  } finally {
    rmSync(folder, { recursive: true });
  }
}, 120_000);
