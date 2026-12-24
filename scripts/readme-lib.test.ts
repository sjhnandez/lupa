import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { format, resolveConfig } from 'prettier';
import { describe, expect, it } from 'vitest';

import { latestReport } from '@/server/latest-report';

import { comparison } from '../test/helpers/eval-report';

import { evalSection, withEvals } from './readme-lib';

const README = join(import.meta.dirname, '..', 'README.md');

describe('evalSection', () => {
  it('says that nothing was measured while the last report is the fake’s', () => {
    const text = evalSection({ ...comparison, impl: 'fake' });
    expect(text).toContain('No model has been measured yet');
    expect(text).not.toContain('|');
  });

  it('has a row for every model, and names the recommended ones', () => {
    const text = evalSection(comparison);
    const rows = text.split('\n').filter((line) => line.startsWith('| ') && !line.includes('---'));
    // Two headers more.
    expect(rows).toHaveLength(comparison.parse.length + comparison.explain.length + 2);
    for (const { model } of [...comparison.parse, ...comparison.explain]) {
      expect(text).toContain(model);
    }
    const { parse, explain } = comparison.recommended;
    expect(text).toContain(`**${parse?.model ?? '?'}** (recommended)`);
    expect(text).toContain(`**${explain?.model ?? '?'}** (recommended)`);
  });

  // The recommendation goes by the test split, so other numbers beside it could contradict it.
  it('gives the numbers of the test split, as /evals does', () => {
    const [first] = comparison.parse;
    if (!first?.test) throw new Error('The made-up report has a test split.');
    const { passedCases, cases } = first.test.score;
    expect(first.all.score.cases).not.toBe(cases);
    const row = evalSection(comparison)
      .split('\n')
      .find((line) => line.startsWith('|') && line.includes(first.model));
    expect(row).toContain(`(${String(passedCases)} of ${String(cases)})`);
  });

  it('marks a model that misses the rule', () => {
    const parse = { model: comparison.parse[0]?.model ?? '', qualifies: false };
    const recommended = { ...comparison.recommended, parse };
    expect(evalSection({ ...comparison, recommended })).toContain('best, but misses the rule');
    expect(evalSection(comparison)).not.toContain('best, but misses the rule');
  });

  it('says when a run stopped early', () => {
    expect(evalSection({ ...comparison, complete: false })).toContain('stopped at its cost cap');
    expect(evalSection(comparison)).not.toContain('cost cap');
  });

  it.each([{ everyCase: false }, { split: 'dev' as const }])(
    'says when only a part was asked: %o',
    (part) => {
      expect(evalSection({ ...comparison, ...part })).toContain('Only some of the questions');
      expect(evalSection(comparison)).not.toContain('Only some of the questions');
    },
  );
});

describe('README.md', () => {
  it('has the results of evals/reports/latest.json. If not, run `pnpm readme:evals`', async () => {
    const readme = readFileSync(README, 'utf8');
    const text = withEvals(readme, evalSection(latestReport()));
    expect(await format(text, { ...(await resolveConfig(README)), parser: 'markdown' })).toBe(
      readme,
    );
  });

  it('refuses a README without the place for them', () => {
    expect(() => withEvals('# Lupa', 'results')).toThrow('README.md needs a line');
  });
});
