import { readFileSync } from 'node:fs';

import { ESLint } from 'eslint';
import tseslint from 'typescript-eslint';
import { describe, expect, it } from 'vitest';

import { logReasons } from '../lint/log-reasons.mjs';

const FIXTURE = 'test/fixtures/log-reasons.ts';

/** The lines the fixture marks with ✗. */
const marked = readFileSync(FIXTURE, 'utf8')
  .split('\n')
  .flatMap((line, i) => (line.includes('// ✗') ? [i + 1] : []));

describe('lupa/log-reasons', () => {
  it('reports every marked line of the fixture, and no other', async () => {
    const eslint = new ESLint({
      overrideConfigFile: true,
      overrideConfig: [
        {
          files: ['**/*.ts'],
          languageOptions: {
            parser: tseslint.parser,
            parserOptions: { projectService: true, tsconfigRootDir: process.cwd() },
          },
          plugins: { lupa: { rules: { 'log-reasons': logReasons } } },
          rules: { 'lupa/log-reasons': 'error' },
        },
      ],
    });
    const [result] = await eslint.lintFiles([FIXTURE]);
    const fatal = result?.messages.filter((m) => m.ruleId === null) ?? [];
    expect(fatal, 'the fixture must parse with type information').toEqual([]);
    const reported = [...new Set(result?.messages.map((m) => m.line))].sort((a, b) => a - b);
    expect(marked.length).toBeGreaterThan(10);
    expect(reported).toEqual(marked);
  }, 60_000);
});
