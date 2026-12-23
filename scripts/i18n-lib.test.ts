import { describe, expect, it } from 'vitest';

import { compare, emptyKeys, flattenKeys, hasProblems, keysUsedIn } from './i18n-lib.ts';

describe('flattenKeys and emptyKeys', () => {
  const catalogue = { A: { title: 'Hi', nav: { home: 'Home', blank: ' ' } }, B: { x: '' } };

  it('flattens nested namespaces into dotted keys', () => {
    expect(flattenKeys(catalogue)).toEqual(['A.title', 'A.nav.home', 'A.nav.blank', 'B.x']);
  });

  it('reports blank values', () => {
    expect(emptyKeys(catalogue)).toEqual(['A.nav.blank', 'B.x']);
  });
});

describe('keysUsedIn', () => {
  it('reads useTranslations and getTranslations bindings in both forms', () => {
    const source = `
      const t = useTranslations('Header');
      const tf = await getTranslations('Footer');
      const tm = await getTranslations({ locale, namespace: "Metadata" });
      t('nav.label'); t("notice"); tf('version', { version }); tm('title');
    `;
    expect(keysUsedIn(source).keys.sort()).toEqual([
      'Footer.version',
      'Header.nav.label',
      'Header.notice',
      'Metadata.title',
    ]);
  });

  it('reads rich, markup, raw and has calls', () => {
    const source = `const t = useTranslations('X'); t.rich('a', {}); t.markup('b'); t.raw('c'); t.has('d');`;
    expect(keysUsedIn(source).keys.sort()).toEqual(['X.a', 'X.b', 'X.c', 'X.d']);
  });

  it('treats a translator without a namespace as the root', () => {
    expect(keysUsedIn(`const t = useTranslations(); t('A.b');`).keys).toEqual(['A.b']);
  });

  it('keeps two components that both call their translator t apart', () => {
    const source = `
      export function Header() {
        const t = useTranslations('Header');
        return t('notice');
      }
      export function Footer() {
        const t = useTranslations('Footer');
        return t('privacy');
      }
    `;
    expect(keysUsedIn(source).keys.sort()).toEqual(['Footer.privacy', 'Header.notice']);
  });

  it("doesn't confuse other identifiers that end with the translator's name", () => {
    const source = `const t = useTranslations('X'); split('no'); obj.t('no'); t('yes');`;
    expect(keysUsedIn(source).keys).toEqual(['X.yes']);
  });

  it('reports calls whose key it cannot read', () => {
    const usage = keysUsedIn(`const t = useTranslations('X'); t(locale); t(\`views.\${kind}\`);`);
    expect(usage.keys).toEqual([]);
    expect(usage.unresolved).toEqual(['t(locale)', 't(`views.${kind}`)']);
  });

  it('takes the keys from an annotation and then accepts the unreadable calls', () => {
    const source = `
      // i18n-keys: LocaleSwitch.en, LocaleSwitch.es
      const t = useTranslations('LocaleSwitch');
      t(locale);
    `;
    const usage = keysUsedIn(source);
    expect(usage.keys.sort()).toEqual(['LocaleSwitch.en', 'LocaleSwitch.es']);
    expect(usage.unresolved).toEqual([]);
  });

  it('takes keys with a hyphen from an annotation', () => {
    const source = `// i18n-keys: A.merchant-lookup, A.b`;
    expect(keysUsedIn(source).keys).toEqual(['A.merchant-lookup', 'A.b']);
  });

  it('ends an annotation at the end of its line', () => {
    const source = `// i18n-keys: A.b\nconst t = useTranslations('A');`;
    expect(keysUsedIn(source).keys).toEqual(['A.b']);
  });
});

describe('compare', () => {
  const en = { A: { a: 'a', b: 'b' } };

  it('passes when both catalogues match and every key is used', () => {
    const report = compare(en, { A: { a: 'á', b: 'b' } }, ['A.a', 'A.b']);
    expect(hasProblems(report)).toBe(false);
  });

  it('finds keys missing on either side, unused keys and undefined uses', () => {
    const report = compare(en, { A: { a: 'á', c: 'c' } }, ['A.a', 'A.z']);
    expect(report.missingInSpanish).toEqual(['A.b']);
    expect(report.missingInEnglish).toEqual(['A.c']);
    expect(report.definedButUnused).toEqual(['A.b']);
    expect(report.usedButUndefined).toEqual(['A.z']);
    expect(hasProblems(report)).toBe(true);
  });

  it('reports empty values in either language', () => {
    const report = compare({ A: { a: '' } }, { A: { a: ' ' } }, ['A.a']);
    expect(report.empty).toEqual(['en: A.a', 'es: A.a']);
  });
});
