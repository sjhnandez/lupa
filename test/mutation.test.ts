import { globSync, readFileSync } from 'node:fs';
import { join, matchesGlob } from 'node:path';

import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { z } from 'zod';

import { filesOf, PARTS } from '../stryker.config.mjs';

/** What mutation testing covers (plan 10.1). A file that is in no part would never be tested, without a word. */

const ROOT = join(import.meta.dirname, '..');
const everything = globSync('src/{core,server}/**/*.ts', { cwd: ROOT })
  .concat('src/db/reason.ts')
  .filter((file) => !file.endsWith('.test.ts'));

/** Every row of the guide that names a file and the code whose mutants make no difference. */
const explained = readFileSync(join(ROOT, 'docs/mutation-testing.md'), 'utf8')
  .split('\n')
  .flatMap((line) => {
    const [, file, code] = /^\| `(src\/[^`]+)` *\| `((?:[^`]|\\\|)+)` *\|/.exec(line) ?? [];
    return file && code ? [{ file, code: code.replaceAll('\\|', '|') }] : [];
  });

/** As Stryker reads its list: in order, with a "!" to take files out. */
const isIn = (patterns: readonly string[], file: string) =>
  patterns.reduce(
    (found, pattern) =>
      pattern.startsWith('!')
        ? found && !matchesGlob(file, pattern.slice(1))
        : found || matchesGlob(file, pattern),
    false,
  );

describe('the parts of mutation testing', () => {
  it('have each file once', () => {
    expect(everything.length).toBeGreaterThan(50);
    for (const file of everything) {
      const parts = Object.keys(PARTS).filter((part) => isIn(filesOf(part), file));
      expect(parts, file).toHaveLength(1);
      expect(isIn(filesOf(undefined), file), file).toBe(true);
    }
  });

  it('name files that exist', () => {
    const named = Object.values(PARTS)
      .flat()
      .map((pattern) => pattern.replace(/^!/, ''))
      .filter((pattern) => !pattern.includes('*'));
    expect(named.filter((file) => !everything.includes(file))).toEqual([]);
  });

  it('all run on GitHub', () => {
    const file = join(ROOT, '.github/workflows/mutation.yml');
    const { jobs } = z
      .object({
        jobs: z.object({
          stryker: z.object({
            strategy: z.object({ matrix: z.object({ part: z.array(z.string()) }) }),
          }),
        }),
      })
      .parse(parse(readFileSync(file, 'utf8')));
    expect(jobs.stryker.strategy.matrix.part.toSorted()).toEqual(Object.keys(PARTS).toSorted());
  });

  it('have a guide that explains only code that is still there', () => {
    expect(explained.length).toBeGreaterThan(40);
    const gone = explained.filter(
      ({ file, code }) =>
        !everything.includes(file) || !readFileSync(join(ROOT, file), 'utf8').includes(code),
    );
    expect(gone).toEqual([]);
  });

  it('refuse a part that is not there', () => {
    expect(() => filesOf('wrods')).toThrow('words, numbers, queries, core, server, database');
  });
});
