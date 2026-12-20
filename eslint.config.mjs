import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';
import { builtinRules } from 'eslint/use-at-your-own-risk';
import jsxA11y from 'eslint-plugin-jsx-a11y';
import tseslint from 'typescript-eslint';

import { logReasons } from './lint/log-reasons.mjs';

// Our own rules: each message names what to use instead. /correct adds rules here for mistakes the
// AI log shows twice. log-reasons is written in lint/. plain-keys is a copy of no-restricted-syntax
// under its own name: one no-restricted-syntax would do, but a file matched by two blocks gets only
// the last block's list, so a second block would switch the first one's restrictions off without a
// word.
const restrictedSyntax = builtinRules.get('no-restricted-syntax');
const lupa = { rules: { 'plain-keys': restrictedSyntax, 'log-reasons': logReasons } };

// What a keyboard event is called where it is handled: e, ev, evt, event, or a name ending in Event.
const KEY_EVENT = '/^(e|ev|evt|event|[a-zA-Z]*Event)$/';
// The keys that keyAction (src/components/keys.ts) owns, as event.key and as event.code.
const PLAIN_KEY = '/^(Arrow(Left|Right|Up|Down)|Home|End|PageUp|PageDown| |Space|Spacebar)$/';
const PLAIN_KEYS_MESSAGE =
  'Read arrows, Home, End, Page Up, Page Down and Space with keyAction (src/components/keys.ts): ' +
  'held with Alt, Ctrl, Meta or Shift they belong to the browser (Alt and the left arrow go back). ' +
  'Enter and Escape may be read from event.key.';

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
    // A key that moves, read without keyAction, takes Alt and the left arrow from the browser. It
    // happened in the charts, the view tabs and both lists of options (AI log, 2026-12-16, "The same
    // bug, fixed in one place only"). Tests and stories press keys; they don't handle them. Only the
    // pages and components handle keys, and a lookup counts only when its key comes off an event, so
    // `labels[row.key]` elsewhere is no concern of this rule.
    files: ['src/{app,components}/**/*.{ts,tsx}'],
    ignores: ['src/components/keys.ts', '**/*.test.{ts,tsx}', '**/*.stories.tsx'],
    plugins: { lupa },
    rules: {
      'lupa/plain-keys': [
        'error',
        {
          selector: `MemberExpression[computed=true][property.object.name=${KEY_EVENT}][property.property.name=/^(key|code)$/]`,
          message: PLAIN_KEYS_MESSAGE,
        },
        {
          selector: `BinaryExpression[left.property.name=/^(key|code)$/][right.value=${PLAIN_KEY}]`,
          message: PLAIN_KEYS_MESSAGE,
        },
        {
          selector: `BinaryExpression[right.property.name=/^(key|code)$/][left.value=${PLAIN_KEY}]`,
          message: PLAIN_KEYS_MESSAGE,
        },
        {
          selector: `SwitchStatement[discriminant.property.name=/^(key|code)$/] > SwitchCase[test.value=${PLAIN_KEY}]`,
          message: PLAIN_KEYS_MESSAGE,
        },
      ],
    },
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
