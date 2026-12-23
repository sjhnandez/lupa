/**
 * Finds the message keys a source file uses, for the i18n check (plan 7.13).
 *
 * It understands translators bound as
 *   const t = useTranslations('Namespace');
 *   const t = await getTranslations('Namespace');
 *   const t = await getTranslations({ locale, namespace: 'Namespace' });
 * and the calls t('key'), t.rich('key'), t.markup('key'), t.raw('key') and t.has('key').
 * A key built at run time (t(variable), t(`views.${kind}`)) can't be seen, so the file lists
 * such keys in a comment instead:   // i18n-keys: Namespace.a, Namespace.b
 */

export type Catalogue = { [key: string]: string | Catalogue };

export function flattenKeys(catalogue: Catalogue, prefix = ''): string[] {
  return Object.entries(catalogue).flatMap(([key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    return typeof value === 'string' ? [path] : flattenKeys(value, path);
  });
}

export function emptyKeys(catalogue: Catalogue, prefix = ''): string[] {
  return Object.entries(catalogue).flatMap(([key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === 'string') return value.trim() === '' ? [path] : [];
    return emptyKeys(value, path);
  });
}

const BINDING =
  /(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:await\s+)?(?:useTranslations|getTranslations)\(\s*([^)]*)\)/g;
const NAMESPACE_STRING = /^\s*(['"])([^'"]*)\1\s*$/;
const NAMESPACE_OPTION = /namespace\s*:\s*(['"])([^'"]*)\1/;
// One line only: the list ends at the end of the comment's line.
const ANNOTATION = /i18n-keys:[ \t]*([\w., \t-]+)/g;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export type Usage = { keys: string[]; unresolved: string[] };

type Binding = { name: string; namespace: string; start: number; end: number };

/**
 * Translator bindings in source order. Each binding owns the text from its declaration up to the
 * next declaration of the same name, so two components in one file can both call their
 * translator `t` with different namespaces.
 */
function bindingsIn(source: string): Binding[] {
  const found = [...source.matchAll(BINDING)].flatMap((match) => {
    const [, name, args = ''] = match;
    if (name === undefined) return [];
    const namespace = NAMESPACE_STRING.exec(args)?.[2] ?? NAMESPACE_OPTION.exec(args)?.[2] ?? '';
    return [{ name, namespace, start: match.index + match[0].length, end: source.length }];
  });
  for (const [i, binding] of found.entries()) {
    const next = found.slice(i + 1).find((other) => other.name === binding.name);
    if (next !== undefined) binding.end = next.start;
  }
  return found;
}

/** Keys used by one file, plus calls whose key can't be read (for the report). */
export function keysUsedIn(source: string): Usage {
  const keys = new Set<string>();
  const unresolved: string[] = [];

  for (const { name, namespace, start, end } of bindingsIn(source)) {
    const call = new RegExp(
      `(?<![\\w$.])${escapeRegExp(name)}(?:\\.(?:rich|markup|raw|has))?\\(\\s*([^,)]*)`,
      'g',
    );
    for (const use of source.slice(start, end).matchAll(call)) {
      const argument = (use[1] ?? '').trim();
      const literal = /^(['"])([^'"]+)\1$/.exec(argument)?.[2];
      if (literal === undefined) {
        unresolved.push(`${name}(${argument})`);
        continue;
      }
      keys.add(namespace ? `${namespace}.${literal}` : literal);
    }
  }

  let annotated = false;
  for (const annotation of source.matchAll(ANNOTATION)) {
    annotated = true;
    for (const key of (annotation[1] ?? '').split(',')) {
      if (key.trim()) keys.add(key.trim());
    }
  }

  // A file that lists its run-time keys has accounted for the calls that can't be read.
  return { keys: [...keys], unresolved: annotated ? [] : unresolved };
}

export type Report = {
  missingInSpanish: string[];
  missingInEnglish: string[];
  empty: string[];
  usedButUndefined: string[];
  definedButUnused: string[];
};

export function compare(
  english: Catalogue,
  spanish: Catalogue,
  used: Iterable<string>,
  coveredByAnnotation: (key: string) => boolean = () => false,
): Report {
  const en = new Set(flattenKeys(english));
  const es = new Set(flattenKeys(spanish));
  const usedSet = new Set(used);
  return {
    missingInSpanish: [...en].filter((k) => !es.has(k)),
    missingInEnglish: [...es].filter((k) => !en.has(k)),
    empty: [
      ...emptyKeys(english).map((k) => `en: ${k}`),
      ...emptyKeys(spanish).map((k) => `es: ${k}`),
    ],
    usedButUndefined: [...usedSet].filter((k) => !en.has(k)),
    definedButUnused: [...en].filter((k) => !usedSet.has(k) && !coveredByAnnotation(k)),
  };
}

export function hasProblems(report: Report): boolean {
  return Object.values(report).some((list) => list.length > 0);
}
