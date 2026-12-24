import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { examples } from '@/data/examples';

import en from '../../../messages/en.json';
import es from '../../../messages/es.json';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

// The picture has no style sheet, so its colors are written out a second time.
describe('the picture of a shared link', () => {
  it('has the colors of the light theme', () => {
    const colors = [...read('./opengraph-image.tsx').matchAll(/#[0-9a-f]{6}/g)].map(([hex]) => hex);
    const tokens = read('../../styles/tokens.css');
    const light = tokens.slice(0, tokens.indexOf('@media'));
    expect(colors).toHaveLength(5);
    for (const color of colors) expect(light).toContain(`: ${color};`);
  });

  it.each([
    ['en', en],
    ['es', es],
  ] as const)('asks one of the examples, which Lupa can answer: %s', (locale, messages) => {
    const questions = examples('us', locale, '2026-11-18').map(({ question }) => question);
    expect(questions).toContain(messages.Metadata.image.question);
  });
});
