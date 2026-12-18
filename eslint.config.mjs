import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';
import jsxA11y from 'eslint-plugin-jsx-a11y';
import tseslint from 'typescript-eslint';

import { logReasons } from './lint/log-reasons.mjs';

// Our own rules (lint/): each message names what to use instead. /correct adds rules here for
// mistakes the AI log shows twice.
const lupa = { rules: { 'log-reasons': logReasons } };

// Plan 10.1: typescript-eslint strict (type-aware), jsx-a11y strict and react-hooks.
// eslint-config-next registers the react, react-hooks, jsx-a11y, import and @next/next plugins
// and already turns on every react-hooks rule, including the React Compiler ones.
export default defineConfig([
  globalIgnores([
    '.next/**',
    'out/**',
    'build/**',
    'coverage/**',
    'storybook-static/**',
    // StrykerJS's sandbox, present only while mutation tests run.
    '.stryker-tmp/**',
    'playwright-report/**',
    'test-results/**',
    '.lighthouseci/**',
    'reports/**',
    '.claude/worktrees/**',
    'next-env.d.ts',
  ]),
  ...nextVitals,
  ...nextTs,
  {
    files: ['**/*.{ts,tsx,mts,cts}'],
    extends: [tseslint.configs.strictTypeChecked],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      // Numbers read fine in template literals; everything else must be converted on purpose.
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
      // A new member of a union (a view kind, an error code) fails every switch that doesn't
      // name it, even one with a default.
      '@typescript-eslint/switch-exhaustiveness-check': 'error',
    },
  },
  {
    // The pure modules: a cast there passes on a value nobody checked, such as a database row or
    // an index out of range. Parse it (src/core/rows.ts), narrow it with a type guard that checks
    // what it claims, or use `must` (src/core/must.ts). Tests, stories, scripts and components
    // keep their casts.
    files: ['src/{core,server,data,db}/**/*.ts'],
    ignores: ['**/*.test.ts', '**/*.int.test.ts'],
    rules: {
      '@typescript-eslint/consistent-type-assertions': ['error', { assertionStyle: 'never' }],
    },
  },
  {
    files: ['**/*.{jsx,tsx}'],
    rules: jsxA11y.flatConfigs.strict.rules,
  },
  {
    // An error's own text is no reason (lint/log-reasons.mjs). Type-aware, so it reads TypeScript
    // only; tests read messages to check them, and the maintainer's module is theirs to decide.
    files: ['**/*.{ts,tsx,mts}'],
    ignores: [
      'src/db/reason.ts',
      '**/*.test.{ts,tsx}',
      '**/*.stories.tsx',
      'e2e/**',
      'test/**',
      'src/ai/**',
    ],
    plugins: { lupa },
    rules: { 'lupa/log-reasons': 'error' },
  },
  {
    // Config files and scripts written in plain JavaScript aren't type-checked.
    files: ['**/*.{js,mjs,cjs}'],
    extends: [tseslint.configs.disableTypeChecked],
  },
  {
    // CommonJS config files (lighthouserc.cjs) load their dependencies with require().
    files: ['**/*.cjs'],
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
]);
