import { existsSync, globSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * A safety net for stories (plan 10.1), where axe checks components in both themes: a component's file
 * that no story uses, even indirectly, has none. It can't tell whether a story draws what it imports.
 */

const ROOT = join(import.meta.dirname, '..');
const COMPONENTS = join(ROOT, 'src/components');
const files = globSync('**/*.tsx', { cwd: COMPONENTS }).map((file) => join(COMPONENTS, file));
const isStory = (file: string) => file.endsWith('.stories.tsx');

/** The files of ours that a file imports, also on demand, but not only for their types. */
function imports(file: string): string[] {
  const code = readFileSync(file, 'utf8').replace(/import type [^;]*;|typeof import\([^)]*\)/g, '');
  const from = code.matchAll(/(?:from|import)\s*\(?\s*'((?:\.|@\/)[^']+)'/g);
  return [...from].flatMap(([, path = '']) => {
    const base = path.startsWith('@/')
      ? join(ROOT, 'src', path.slice(2))
      : join(dirname(file), path);
    return [`${base}.tsx`, `${base}.ts`].filter((candidate) => existsSync(candidate));
  });
}

function reachable(start: string[]): Set<string> {
  const seen = new Set(start);
  for (const file of seen) for (const next of imports(file)) seen.add(next);
  return seen;
}

describe('stories', () => {
  const stories = files.filter(isStory);

  it('use the file of every component', () => {
    const drawn = reachable(stories);
    const missing = files.filter(
      (file) => !/\.(test|stories)\.tsx$/.test(file) && !drawn.has(file),
    );
    expect(stories.length).toBeGreaterThan(5);
    expect(missing.map((file) => relative(ROOT, file))).toEqual([]);
  });

  it.each(stories.map((file) => relative(COMPONENTS, file)))('%s has one in Spanish', (file) => {
    expect(readFileSync(join(COMPONENTS, file), 'utf8')).toMatch(/locale: 'es'/);
  });
});
