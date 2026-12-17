import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { AA_NON_TEXT, AA_TEXT, contrastRatio } from '@/core/contrast';

const css = readFileSync(new URL('./tokens.css', import.meta.url), 'utf8');

type Block = Record<string, string>;

function declarations(body: string): Block {
  const block: Block = {};
  for (const match of body.matchAll(/(--[a-z0-9-]+)\s*:\s*(#[0-9a-f]{3,6})\s*;/gi)) {
    const [, name, value] = match;
    if (name !== undefined && value !== undefined) block[name] = value.toLowerCase();
  }
  return block;
}

function blockAfter(selector: string, from = 0): Block {
  const start = css.indexOf(selector, from);
  if (start === -1) throw new Error(`Selector not found in tokens.css: ${selector}`);
  const open = css.indexOf('{', start);
  const close = css.indexOf('}', open);
  return declarations(css.slice(open + 1, close));
}

const light = blockAfter(':root {');
const darkBySystem = blockAfter(":root:not([data-theme='light'])");
const darkByChoice = blockAfter(":root[data-theme='dark']");
const forced: Block = {};
for (const [, name, value] of css
  .slice(css.indexOf('@media (forced-colors: active)'))
  .matchAll(/(--[a-z0-9-]+): (\w+);/g)) {
  if (name !== undefined && value !== undefined) forced[name] = value;
}

const themes = { light, dark: darkByChoice };
const surfaces = ['--surface-page', '--surface-card'];
const textTokens = ['--ink', '--ink-secondary', '--success'];
const nonTextTokens = [
  '--border-control',
  '--accent',
  '--focus-ring',
  '--chart-muted',
  '--chart-previous',
  '--chart-current',
  '--series-2',
  '--series-3',
  '--status-good',
  '--status-warning',
  '--status-serious',
  '--status-critical',
];
/** Lines that only decorate. */
const decorative = ['--hairline', '--chart-grid', '--chart-axis'];

/**
 * Under 3:1 in the palette itself. They may be used only with words beside them: a label, an icon with
 * its text, or a table (docs/design/palette-check.md).
 */
const needWords = [
  'light: --series-2 on --surface-card',
  'light: --series-2 on --surface-page',
  'light: --series-3 on --surface-card',
  'light: --series-3 on --surface-page',
  'light: --status-good on --surface-page',
  'light: --status-serious on --surface-card',
  'light: --status-serious on --surface-page',
  'light: --status-warning on --surface-card',
  'light: --status-warning on --surface-page',
];

function pairs(foregrounds: string[]) {
  return Object.entries(themes).flatMap(([theme, block]) =>
    foregrounds.flatMap((fg) => surfaces.map((bg) => ({ theme, fg, bg, block }))),
  );
}

describe('tokens.css', () => {
  it('defines the same dark values for the system preference and the explicit choice', () => {
    expect(Object.keys(darkBySystem).length).toBeGreaterThan(0);
    expect(darkBySystem).toEqual(darkByChoice);
  });

  it('overrides every light colour token in dark mode', () => {
    expect(Object.keys(darkByChoice).sort()).toEqual(Object.keys(light).sort());
  });

  it.each(pairs(textTokens))('$theme: $fg on $bg is at least 4.5:1', ({ block, fg, bg }) => {
    expect(contrastRatio(block[fg] ?? '', block[bg] ?? '')).toBeGreaterThanOrEqual(AA_TEXT);
  });

  it('has marks of at least 3:1, but for the ones that always come with words', () => {
    const low = pairs(nonTextTokens)
      .filter(({ block, fg, bg }) => contrastRatio(block[fg] ?? '', block[bg] ?? '') < AA_NON_TEXT)
      .map(({ theme, fg, bg }) => `${theme}: ${fg} on ${bg}`);
    expect(low.sort()).toEqual(needWords);
  });

  it('has a rule for every token', () => {
    expect([...surfaces, ...textTokens, ...nonTextTokens, ...decorative].sort()).toEqual(
      Object.keys(light).sort(),
    );
  });

  it("gives every token one of the visitor's own colours when colours are forced", () => {
    expect(Object.keys(forced).sort()).toEqual(Object.keys(light).sort());
    const system = ['Canvas', 'CanvasText', 'ButtonBorder', 'Highlight'];
    expect(Object.values(forced).filter((value) => !system.includes(value))).toEqual([]);
  });
});
