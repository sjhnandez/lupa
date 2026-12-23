import { globSync, readFileSync } from 'node:fs';

import ts from 'typescript';
import { describe, expect, it } from 'vitest';

import config from '../playwright.visual.config';

// The screenshots run in one image that draws the same pixels every time, so any difference is a
// change of ours (ADR 0009). Twice a tolerance chosen by feel let a change through: 0.1% of the
// pixels, which let "0% más" become "$ 300 más", and then Playwright's default `threshold`, which
// lets each pixel's colour shift by about 50 shades of gray (AI log, 2026-12-16, "Screenshots that
// let a line of text change"). Loosening the gate needs its measured cause in the pull request: change it here.

const TOLERANCES = ['maxDiffPixels', 'maxDiffPixelRatio', 'threshold'] as const;
const COMPARISONS = new Set(['toHaveScreenshot', 'toMatchSnapshot']);

type Options = Partial<Record<(typeof TOLERANCES)[number], number>> | undefined;

/** Each tolerance in a set of options that isn't 0, as `name: value`. */
const loose = (options: Options) =>
  TOLERANCES.flatMap((name) => {
    const value = options?.[name];
    return value === undefined || value === 0 ? [] : [`${name}: ${String(value)}`];
  });

/**
 * Every screenshot in these files whose options allow a difference, or can't be read where they are
 * written: options passed as a variable or a spread could hold anything. Read with TypeScript, so a
 * quoted key or a shorthand property counts as one written plainly.
 */
function looseScreenshots(files: readonly string[]): string[] {
  return files.flatMap((file) => {
    const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest);
    const found: string[] = [];
    const at = (node: ts.Node) =>
      `${file}:${String(source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1)}`;
    const visit = (node: ts.Node): void => {
      if (
        ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression) &&
        COMPARISONS.has(node.expression.name.text)
      ) {
        // The options come last; a name alone (a string) comes first.
        for (const arg of node.arguments) {
          if (ts.isStringLiteralLike(arg) || ts.isTemplateExpression(arg)) continue;
          if (!ts.isObjectLiteralExpression(arg)) {
            found.push(`${at(arg)}: options that can't be read here`);
            continue;
          }
          for (const property of arg.properties) {
            if (ts.isSpreadAssignment(property)) {
              found.push(`${at(property)}: options spread from elsewhere`);
              continue;
            }
            const name = property.name;
            const key =
              ts.isIdentifier(name) || ts.isStringLiteralLike(name) ? name.text : undefined;
            if (!TOLERANCES.some((tolerance) => tolerance === key)) continue;
            const value = ts.isPropertyAssignment(property) ? property.initializer : undefined;
            if (!(value && ts.isNumericLiteral(value) && Number(value.text) === 0)) {
              found.push(
                `${at(property)}: ${String(key)} ${value ? value.getText(source) : '(shorthand)'}`,
              );
            }
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
    return found;
  });
}

/**
 * Every Playwright file that compares a screenshot: under e2e/, or importing @playwright/test, so a
 * helper elsewhere counts. Vitest's own toMatchSnapshot compares text, not pixels.
 */
const comparingFiles = () =>
  globSync('**/*.{ts,tsx}', {
    exclude: (path) => path.includes('node_modules') || path.startsWith('.'),
  })
    .filter((file) => file !== 'test/visual-tolerance.test.ts')
    .filter((file) => {
      const text = readFileSync(file, 'utf8');
      return (
        (file.startsWith('e2e/') || text.includes("'@playwright/test'")) &&
        /toHaveScreenshot|toMatchSnapshot/.test(text)
      );
    });

describe('the visual comparison', () => {
  const options = config.expect?.toHaveScreenshot;

  it('lets no pixel differ', () => {
    expect(options?.maxDiffPixels).toBe(0);
    expect(options?.maxDiffPixelRatio ?? 0).toBe(0);
  });

  it("lets no pixel's colour shift, and says so, since Playwright's default threshold is 0.2", () => {
    expect(options?.threshold).toBe(0);
  });

  it('is not loosened for any one project', () => {
    const projects = config.projects ?? [];
    expect(projects.length).toBeGreaterThan(0);
    for (const project of projects) {
      expect(loose(project.expect?.toHaveScreenshot), project.name).toEqual([]);
      expect(project.ignoreSnapshots, project.name).not.toBe(true);
    }
  });

  it('never skips or rewrites the baselines on its own', () => {
    expect(config.ignoreSnapshots).not.toBe(true);
    expect([undefined, 'none', 'missing']).toContain(config.updateSnapshots);
  });

  it('is not loosened for any one screenshot', () => {
    const files = comparingFiles();
    expect(files).toContain('e2e/visual/compare.ts');
    expect(looseScreenshots(files)).toEqual([]);
  });

  // It waits until everything has loaded. 45 baselines were once taken before that, 24 of them with
  // "Loading…" in place of the chart or the list (AI log, 2026-12-22).
  it('goes through comparePage, the only place that takes a picture', () => {
    const takers = comparingFiles().filter((file) => file !== 'playwright.visual.config.ts');
    expect(takers).toEqual(['e2e/visual/compare.ts']);
  });
});
