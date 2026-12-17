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

const themes = { light, dark: darkByChoice };
const surfaces = ['--surface-page', '--surface-card'];
const textTokens = ['--ink', '--ink-secondary'];
const nonTextTokens = [
  '--border-control',
  '--accent',
  '--focus-ring',
  '--chart-muted',
  '--chart-previous',
  '--chart-current',
  '--change-worse',
  '--change-better',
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

  it.each(pairs(nonTextTokens))('$theme: $fg against $bg is at least 3:1', ({ block, fg, bg }) => {
    expect(contrastRatio(block[fg] ?? '', block[bg] ?? '')).toBeGreaterThanOrEqual(AA_NON_TEXT);
  });
});
