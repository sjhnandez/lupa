import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join, relative } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '..');
const MIGRATIONS = join(ROOT, 'src/db/migrations');

/** Every file under `dir`, relative to it, with its content. */
function snapshot(dir: string): Record<string, string> {
  const entries = readdirSync(dir, { recursive: true, withFileTypes: true });
  return Object.fromEntries(
    entries
      .filter((entry) => entry.isFile())
      .map((entry) => {
        const path = join(entry.parentPath, entry.name);
        return [relative(dir, path), readFileSync(path, 'utf8')];
      }),
  );
}

describe('src/db/migrations', () => {
  let scratch: string | undefined;
  afterEach(() => {
    if (scratch) rmSync(scratch, { recursive: true, force: true });
  });

  it('match src/db/schema.ts: generating from the schema adds nothing (run pnpm db:generate)', () => {
    // drizzle-kit takes --out relative to the working directory, so the copy stays inside it.
    const cache = join(ROOT, 'node_modules/.cache');
    mkdirSync(cache, { recursive: true });
    scratch = mkdtempSync(join(cache, 'migrations-'));
    cpSync(MIGRATIONS, scratch, { recursive: true });

    const result = spawnSync(
      join(ROOT, 'node_modules/.bin/drizzle-kit'),
      [
        'generate',
        '--dialect=postgresql',
        '--schema=./src/db/schema.ts',
        `--out=./${relative(ROOT, scratch)}`,
      ],
      { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    );

    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(result.stdout).toContain('No schema changes');
    expect(snapshot(scratch)).toEqual(snapshot(MIGRATIONS));
  }, 60_000);
});
