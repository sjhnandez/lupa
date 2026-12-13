/**
 * `pnpm i18n:check` (plan 7.13): fails when en.json and es.json differ in keys, when a value is
 * empty, when code uses a key that doesn't exist, or when a key is defined but never used.
 * Tests and stories don't count as uses.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { compare, hasProblems, keysUsedIn, type Catalogue } from './i18n-lib.ts';

function readCatalogue(locale: string): Catalogue {
  return JSON.parse(readFileSync(`messages/${locale}.json`, 'utf8')) as Catalogue;
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    const isSource = /\.(ts|tsx)$/.test(entry.name);
    const isTestOrStory = /\.(test|int\.test|stories)\.(ts|tsx)$/.test(entry.name);
    return isSource && !isTestOrStory ? [path] : [];
  });
}

const used = new Set<string>();
const unresolved: string[] = [];
for (const file of sourceFiles('src')) {
  const usage = keysUsedIn(readFileSync(file, 'utf8'));
  for (const key of usage.keys) used.add(key);
  for (const call of usage.unresolved) unresolved.push(`${file}: ${call}`);
}

const report = compare(readCatalogue('en'), readCatalogue('es'), used);

const labels: Record<keyof typeof report, string> = {
  missingInSpanish: 'In en.json but missing from es.json',
  missingInEnglish: 'In es.json but missing from en.json',
  empty: 'Empty values',
  usedButUndefined: 'Used in code but not defined',
  definedButUnused: 'Defined but never used',
};

for (const [field, label] of Object.entries(labels) as [keyof typeof report, string][]) {
  if (report[field].length > 0) {
    console.error(`✗ ${label}:\n  ${report[field].join('\n  ')}`);
  }
}

if (unresolved.length > 0) {
  console.error(
    `✗ Calls whose key can't be read; list the keys in an "i18n-keys:" comment:\n  ${unresolved.join('\n  ')}`,
  );
}

if (hasProblems(report) || unresolved.length > 0) process.exit(1);
console.log(`✓ Message catalogues agree: ${String(used.size)} keys, all used, in en and es.`);
