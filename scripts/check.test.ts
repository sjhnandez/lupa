import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, it } from 'vitest';

import config from '../playwright.config';

// The projects are split between this machine and Playwright's image, by name, in two places.
it('runs every Playwright project once in `pnpm check`', () => {
  const read = (file: string) => readFileSync(join(import.meta.dirname, '..', file), 'utf8');
  const { scripts } = JSON.parse(read('package.json')) as { scripts: Record<string, string> };
  const check = read('scripts/check.ts');
  expect(check).toContain("script: 'test:e2e:webkit'");

  const named = [...`${check} ${scripts['test:e2e:webkit'] ?? ''}`.matchAll(/--project=([\w-]+)/g)];
  expect(named.map(([, name]) => name).sort()).toEqual(
    config.projects?.map(({ name }) => name).sort(),
  );
});
