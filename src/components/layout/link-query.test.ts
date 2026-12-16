import { describe, expect, it } from 'vitest';

import { datasetHref, languageHref, pageHref } from './link-query';

const query = (text: string) => new URLSearchParams(text);

describe('languageHref', () => {
  it('spells out the default dataset of the language the visitor is leaving', () => {
    expect(languageHref('/', query(''), 'en')).toBe('/?ds=us');
    expect(languageHref('/', query(''), 'es')).toBe('/?ds=co');
    expect(languageHref('/about', query(''), 'en')).toBe('/about?ds=us');
  });

  it('keeps a chosen dataset, the query and the question', () => {
    const href = languageHref('/', query('ds=co&s=eyJ2IjoxfQ&q=¿cuánto gasté?'), 'en');
    expect(Object.fromEntries(new URL(href, 'https://x').searchParams)).toEqual({
      ds: 'co',
      s: 'eyJ2IjoxfQ',
      q: '¿cuánto gasté?',
    });
  });

  it('replaces a dataset that does not exist with the one on screen', () => {
    expect(languageHref('/', query('ds=mx'), 'es')).toBe('/?ds=co');
  });

  it("leaves the page's own query alone", () => {
    const own = query('ds=us');
    languageHref('/', own, 'es');
    expect(own.toString()).toBe('ds=us');
  });
});

describe('datasetHref', () => {
  it('opens the explorer with only the dataset', () => {
    expect(datasetHref('us')).toBe('/?ds=us');
    expect(datasetHref('co')).toBe('/?ds=co');
  });
});

describe('pageHref', () => {
  it('carries a chosen dataset and nothing else', () => {
    expect(pageHref('/about', query('ds=co&s=abc&q=hi'))).toBe('/about?ds=co');
    expect(pageHref('/', query('ds=us'))).toBe('/?ds=us');
  });

  it('adds nothing when none was chosen, or it does not exist', () => {
    expect(pageHref('/about', query(''))).toBe('/about');
    expect(pageHref('/about', query('ds=mx&s=abc'))).toBe('/about');
  });
});
