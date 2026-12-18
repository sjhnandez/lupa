import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import config from '../playwright.visual.config';

// The screenshots run in one image that draws the same pixels every time, so any difference is a
// change of ours (ADR 0009). Twice a tolerance chosen by feel let a change through: 0.1% of the
// pixels, which let "0% más" become "$ 300 más", and then Playwright's default `threshold`, which
// lets each pixel's colour shift by about 50 shades of gray (AI log, 2026-12-16, "Screenshots that
// let a line of text change"). Loosening either is a decision for the maintainer: change it here.
const options = config.expect?.toHaveScreenshot;

/** Every tolerance that a spec passes to one screenshot, as `file: name: value`, when it isn't 0. */
function looseScreenshots(dir: string): string[] {
  const files = readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((f) =>
    f.endsWith('.ts'),
  );
  return files.flatMap((file) =>
    [
      ...readFileSync(join(dir, file), 'utf8').matchAll(
        /\b(maxDiffPixels|maxDiffPixelRatio|threshold)\s*:\s*([^,}\s]+)/g,
      ),
    ]
      .filter(([, , value]) => value !== '0')
      .map(([, name, value]) => `${file}: ${String(name)}: ${String(value)}`),
  );
}

describe('the visual comparison', () => {
  it('lets no pixel differ', () => {
    expect(options?.maxDiffPixels).toBe(0);
    expect(options?.maxDiffPixelRatio ?? 0).toBe(0);
  });

  it("lets no pixel's colour shift, and says so, since Playwright's default threshold is 0.2", () => {
    expect(options?.threshold).toBe(0);
  });

  it('is not loosened for any one screenshot', () => {
    expect(looseScreenshots('e2e')).toEqual([]);
  });
});
