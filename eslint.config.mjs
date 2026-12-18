import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';
import { builtinRules } from 'eslint/use-at-your-own-risk';
import jsxA11y from 'eslint-plugin-jsx-a11y';
import tseslint from 'typescript-eslint';

// Our own rules, each a copy of no-restricted-syntax under its own name. One no-restricted-syntax
// would do, but a file matched by two blocks gets only the last block's list, so a second block
// would switch the first one's restrictions off without a word. Each rule's message names what to
// use instead; /correct adds rules here for mistakes the AI log shows twice.
const restrictedSyntax = builtinRules.get('no-restricted-syntax');
const lupa = { rules: { 'log-reasons': restrictedSyntax } };

const LOG_REASONS_MESSAGE =
  "Say why it failed with reasonFor(error) (src/db/reason.ts): a Drizzle error's message is the " +
  "whole statement with every parameter and its reason is in `cause`, and a refused host's " +
  'AggregateError has no message.';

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
    // An error's message is no reason: Drizzle's is the whole statement with every parameter. The
    // cron logged it in M1.3, through a variable, and M1.8 copied it twice (AI log, 2026-12-16, "The
    // logs left out why a query failed"). So reading it off an error fails anywhere but reasonFor,
    // and so does logging the error itself. Tests read messages to check them.
    files: ['**/*.{ts,tsx,mts,mjs}'],
    ignores: ['src/db/reason.ts', '**/*.test.{ts,tsx}', '**/*.stories.tsx', 'e2e/**', 'test/**'],
    plugins: { lupa },
    rules: {
      'lupa/log-reasons': [
        'error',
        {
          selector:
            'MemberExpression[object.name=/^(e|err|error|cause)$/][property.name=/^(message|stack)$/]',
          message: LOG_REASONS_MESSAGE,
        },
        {
          selector:
            "CallExpression[callee.object.name='console'] > Identifier[name=/^(e|err|error|cause)$/]",
          message: LOG_REASONS_MESSAGE,
        },
        {
          selector:
            "CallExpression[callee.object.name='console'] CallExpression[callee.name='String'] > Identifier[name=/^(e|err|error|cause)$/]",
          message: LOG_REASONS_MESSAGE,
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
