import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

// Local development, CI and the integration tests must run the same Postgres. Dependabot bumps
// only docker-compose.yml, so this fails until the other two copies are updated with it.
const FILES = ['docker-compose.yml', '.github/workflows/ci.yml', 'test/helpers/postgres.ts'];
const IMAGE = /postgres:[\w.-]+/g;

function imagesIn(file: string): string[] {
  return readFileSync(file, 'utf8').match(IMAGE) ?? [];
}

describe('the Postgres image', () => {
  it.each(FILES)('is named in %s', (file) => {
    expect(imagesIn(file).length).toBeGreaterThan(0);
  });

  it('is the same tag everywhere', () => {
    const tags = new Set(FILES.flatMap(imagesIn));
    expect([...tags]).toEqual(['postgres:17.12-alpine']);
  });
});
