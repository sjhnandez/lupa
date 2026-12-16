import { daysBetween } from './dates.ts';
import type { FactKind, Facts } from './facts.ts';
import type { Locale } from './format.ts';

/**
 * The numbers backstop (plan 7.8): every number in Explain's text must be one of the facts.
 * `checkNumbers` reads the numbers back out of the text, in digits or in words, and matches each
 * against facts of its own kind: "13 transactions" doesn't pass because the period ends on the
 * 13th, nor "12%" because something cost $12.
 *
 * It is strict on purpose: text it can't verify is hidden, which costs less than a wrong number
 * on screen. An amount needs its currency, separators must be the locale's, and an explicit sign
 * must be right. Comparisons the facts don't state ("twice", "half", "3x") never pass.
 *
 * It checks numbers, not claims: "more" for "less", a right number on the wrong merchant, and
 * "one" or "un", which are usually articles, are beyond it.
 */

type Currency = Facts['currency'];

type Kind = FactKind | 'duration' | 'date' | 'year' | 'unsupported';

export type FoundNumber = {
  /** As written: "$1,234.50", "20 mil pesos", "thirteen". */
  text: string;
  kind: Kind;
  /** Null when it can't be read, as in "1,23". */
  value: number | null;
};

export type NumberCheck = {
  ok: boolean;
  found: FoundNumber[];
  /** The ones that match no fact, as written. */
  unknown: string[];
};

// Reading digits.

/** "1,234.50" or "1.234,50" as a number, or null if the separators aren't the locale's. */
export function parseLocaleNumber(digits: string, decimalComma: boolean): number | null {
  const [group, decimal] = decimalComma ? ['.', ','] : [',', '.'];
  const [whole = '', fraction, ...rest] = digits.split(decimal);
  const groups = whole.split(group);
  const grouped =
    groups.length === 1 ||
    (/^\d{1,3}$/.test(groups[0] ?? '') && groups.slice(1).every((g) => /^\d{3}$/.test(g)));
  if (rest.length > 0 || !grouped || fraction?.includes(group)) return null;
  return Number(`${groups.join('')}${fraction === undefined ? '' : `.${fraction}`}`);
}

const MULTIPLIERS: Record<string, number> = {
  k: 1e3,
  mil: 1e3,
  thousand: 1e3,
  m: 1e6,
  million: 1e6,
  millions: 1e6,
  millón: 1e6,
  millones: 1e6,
  'mil millones': 1e9,
  b: 1e9,
  bn: 1e9,
  billion: 1e9,
};
const CURRENCIES: Record<string, Currency> = {
  us$: 'USD',
  usd: 'USD',
  dollar: 'USD',
  dollars: 'USD',
  dólar: 'USD',
  dólares: 'USD',
  cop: 'COP',
  cop$: 'COP',
  col$: 'COP',
  peso: 'COP',
  pesos: 'COP',
};

const END = String.raw`(?![\p{L}\p{N}])`;
const CURRENCY_WORD = String.raw`(?:\s*(?:de\s+)?(?<after>USD|COP|dollars?|dólar(?:es)?|pesos?)${END})?`;
const PERCENT = String.raw`(?:\s*(?<percent>%|percent${END}|per\s+cent${END}|por\s+ciento${END}))?`;
const DURATION = String.raw`(?:[\s-]+(?<duration>days?|weeks?|months?|quarters?|years?|días?|semanas?|mes(?:es)?|trimestres?|años?)${END})?`;
/** "3x", "3 times", "3 veces", "1/3", "2nd": comparisons and ranks the facts never state. */
const TIMES = String.raw`(?:(?<times>\s*(?:[x×](?![\p{L}])|times${END}|veces${END}|/\s*\d+)|\p{L}+|\s*-?fold${END}))?`;

const IN_DIGITS = new RegExp(
  String.raw`(?<before>(?:US|COL|COP)\$|(?:USD|COP)(?=[\s$\d])\s?\$?|\p{Sc})?\s?(?<digits>\d(?:[.,]?\d)*)` +
    String.raw`(?:\s?(?<multiplier>mil\s+millones|millones|millón|millions?|thousand|billion|mil|bn|[KkMB])${END})?` +
    `${PERCENT}${CURRENCY_WORD}${DURATION}${TIMES}`,
  'giu',
);

// Reading words.

const numberWords = (words: string, first: number, step = 1) =>
  Object.fromEntries(words.split(' ').map((word, i) => [word, first + i * step]));

/** Words that add up ("twenty five") and words that multiply what precedes them ("thousand"). */
const WORDS: Record<
  Locale,
  {
    add: Record<string, number>;
    multiply: Record<string, number>;
    one: string[];
    joins: string[];
    never: RegExp;
  }
> = {
  en: {
    add: {
      ...numberWords(
        'two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen',
        2,
      ),
      ...numberWords('twenty thirty forty fifty sixty seventy eighty ninety', 20, 10),
      zero: 0,
    },
    multiply: { hundred: 100, thousand: 1e3, million: 1e6, billion: 1e9 },
    one: ['a', 'an', 'one'],
    joins: ['and'],
    never:
      /\b(?:half|halved|twice|double[ds]?|doubling|triple[ds]?|tripling|thrice|quadrupled?|thirds?|a quarter of|quarters of|dozens?|hundreds|thousands|millions)\b/giu,
  },
  es: {
    add: {
      ...numberWords(
        'dos tres cuatro cinco seis siete ocho nueve diez once doce trece catorce quince dieciséis diecisiete dieciocho diecinueve veinte veintiuno veintidós veintitrés veinticuatro veinticinco veintiséis veintisiete veintiocho veintinueve treinta',
        2,
      ),
      ...numberWords('cuarenta cincuenta sesenta setenta ochenta noventa', 40, 10),
      ...numberWords(
        'doscientos trescientos cuatrocientos quinientos seiscientos setecientos ochocientos novecientos',
        200,
        100,
      ),
      ...numberWords(
        'doscientas trescientas cuatrocientas quinientas seiscientas setecientas ochocientas novecientas',
        200,
        100,
      ),
      cero: 0,
      veintiún: 21,
      veintiuna: 21,
      cien: 100,
      ciento: 100,
    },
    multiply: { mil: 1e3, millón: 1e6, millones: 1e6 },
    one: ['un', 'uno', 'una'],
    joins: ['y'],
    never:
      /(?<![\p{L}])(?:mitad|dobles?|triples?|duplic\p{L}+|triplic\p{L}+|cuádruple|tercios?|tercera parte|cuarta parte|un cuarto de|tres cuartos|docenas?|cientos|miles)(?![\p{L}])/giu,
  },
};

/**
 * The numbers written in words, as [start, end, value]. A lone "a", "one" or "un" isn't counted:
 * it needs a multiplier after it ("a thousand").
 */
function wordNumbers(text: string, locale: Locale): [number, number, number][] {
  // Maps, because any word can be looked up: `'constructor' in {}` is true.
  const add = new Map(Object.entries(WORDS[locale].add));
  const multiply = new Map(Object.entries(WORDS[locale].multiply));
  const { one, joins } = WORDS[locale];
  const words = [...text.matchAll(/\p{L}+/gu)].map((m) => ({
    word: m[0].toLowerCase(),
    start: m.index,
    end: m.index + m[0].length,
  }));
  const found: [number, number, number][] = [];
  for (let i = 0; i < words.length; i += 1) {
    let total = 0;
    let part = 0;
    let last = -1;
    for (let j = i; j < words.length; j += 1) {
      const { word, start } = words[j] ?? { word: '', start: 0 };
      const previous = words[j - 1];
      if (j > i && !/^[\s-]*$/.test(text.slice(previous?.end, start))) break;
      const next = words[j + 1]?.word ?? '';
      const added = add.get(word);
      const factor = multiply.get(word);
      if (added !== undefined) part += added;
      else if (factor === 100) part = (part || 1) * 100;
      else if (factor !== undefined) {
        // "dos mil millones" multiplies everything so far; "two thousand five" starts anew.
        total = factor >= 1e6 ? (total + part || 1) * factor : total + (part || 1) * factor;
        part = 0;
      } else if (one.includes(word) && multiply.has(next) && j === i) part = 1;
      else if (j > i && joins.includes(word) && add.has(next)) continue;
      else break;
      last = j;
    }
    if (last < 0) continue;
    found.push([words[i]?.start ?? 0, words[last]?.end ?? 0, total + part]);
    i = last;
  }
  return found;
}

const AFTER_WORDS = new RegExp(
  `^${PERCENT}${CURRENCY_WORD}${DURATION}(?<times>\\s+(?:times|veces)${END})?`,
  'iu',
);

// Dates.

const DAY = String.raw`(\d{1,2})(?:st|nd|rd|th)?`;
const TO = String.raw`(?:\s*(?:[–-]|to|and|through|al|a|y)\s*)`;

/**
 * One language's dates, with its months as each of `tags` shortens them ("sep", "sept"). Not both
 * languages at once: "ago" is August in Spanish.
 */
function datePatterns(tags: string[]) {
  const months = new Map(
    tags.flatMap((tag) =>
      (['long', 'short'] as const).flatMap((month) =>
        Array.from({ length: 12 }, (_, i): [string, number] => [
          new Intl.DateTimeFormat(tag, { month, timeZone: 'UTC' })
            .format(new Date(Date.UTC(2024, i, 1)))
            .toLowerCase()
            .replace('.', ''),
          i + 1,
        ]),
      ),
    ),
  );
  // CLDR has one of these per language, but both are written.
  months.set('sep', 9).set('sept', 9);
  const month = `(?:${[...months.keys()].sort((a, b) => b.length - a.length).join('|')})`;
  const days = String.raw`\d{1,2}(?:${TO}\d{1,2})?`;
  return {
    months,
    /** "December 1–13, 2026" */
    monthFirst: new RegExp(
      String.raw`(?<![\p{L}])(${month})\.?\s+${DAY}(?:${TO}${DAY})?${END}(?:,?\s+(\d{4})${END})?`,
      'giu',
    ),
    /** "del 1 al 13 de diciembre de 2026" */
    dayFirst: new RegExp(
      String.raw`(?<![\p{N}.,])${DAY}(?:${TO}${DAY})?\s+(?:de\s+)?(${month})\.?${END}(?:\s+(?:del?\s+)?(\d{4})${END})?`,
      'giu',
    ),
    /** Phrases that start or end with part of a date, so that a longer one may contain them. */
    opens: new RegExp(String.raw`^(?:${days}\s(?:de\s)?)?${month}(?!\p{L})`, 'iu'),
    closes: new RegExp(String.raw`(?<!\p{L})${month}(?:\s${days})?$`, 'iu'),
  };
}
const DATES: Record<Locale, ReturnType<typeof datePatterns>> = {
  en: datePatterns(['en']),
  es: datePatterns(['es', 'es-419', 'es-US', 'es-CO']),
};
const NO_DAY_BEFORE = String.raw`(?<!\p{N}(?:${TO}|\s+)(?:de\s+)?)`;
const NO_DAY_AFTER = String.raw`(?!(?:${TO}|\s+)\p{N})`;
const YEAR =
  /(?<![\p{Sc}\p{N}.,]\s?)(?:19|20|21)\d{2}(?![\p{L}\p{N}%]|[.,]\d|\s*(?:%|percent|por ciento|dollars?|dólares|pesos|USD|COP|transactions?|movimientos|compras|purchases))/giu;

// The check.

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
/** Every space is a plain one and every minus a hyphen, so phrases match however they're typed. */
const normalize = (text: string) =>
  text.normalize('NFC').replace(/\s/gu, ' ').replace(/[−‐‑]/g, '-');

export function checkNumbers(original: string, facts: Facts): NumberCheck {
  const { locale, currency, numbers, periods } = facts;
  const decimalComma = locale === 'es' && currency === 'COP';
  const { months, monthFirst, dayFirst, opens, closes } = DATES[locale];
  const found: (FoundNumber & { ok: boolean })[] = [];
  let text = normalize(original);

  // What was read is blanked out, so nothing is read twice.
  const blank = (start: number, end: number) => {
    text = `${text.slice(0, start)}${'\u0000'.repeat(end - start)}${text.slice(end)}`;
  };
  const scan = (
    pattern: RegExp,
    read: (match: RegExpMatchArray) => Omit<FoundNumber, 'text'> & { ok: boolean },
  ) => {
    for (const match of [...text.matchAll(pattern)]) {
      found.push({ text: match[0].trim(), ...read(match) });
      blank(match.index, match.index + match[0].length);
    }
  };

  // Names, periods and searched text, as the facts write them, aren't numbers the model made up.
  const phrases = [...facts.phrases, ...periods.flatMap((p) => [p.phrase, p.label])]
    .map(normalize)
    .filter((phrase) => /\p{N}|\p{L}/u.test(phrase))
    .sort((a, b) => b.length - a.length);
  for (const phrase of phrases) {
    // "December" inside "December 25" is part of a date, which the scans below read.
    const before = opens.test(phrase) ? NO_DAY_BEFORE : '';
    const after = closes.test(phrase) ? NO_DAY_AFTER : '';
    const whole = new RegExp(
      String.raw`(?<![\p{L}\p{N}])${before}${escape(phrase)}(?![\p{L}\p{N}]|[.,]\d)${after}`,
      'giu',
    );
    for (const match of [...text.matchAll(whole)])
      blank(match.index, match.index + match[0].length);
  }

  // Days must be the ends of a period, and years must be in one.
  const edges = periods.flatMap((p) => [p.from, p.to]);
  const isEdge = (month: string, day: string, year: string | undefined) => {
    const end = `-${String(months.get(month.toLowerCase())).padStart(2, '0')}-${day.padStart(2, '0')}`;
    return edges.some(
      (edge) => edge.endsWith(end) && (year === undefined || edge.startsWith(year)),
    );
  };
  const date = (month = '', first = '', second?: string, year?: string) => ({
    kind: 'date' as const,
    value: Number(first),
    ok: isEdge(month, first, year) && (second === undefined || isEdge(month, second, year)),
  });
  scan(monthFirst, ([, month, first, second, year]) => date(month, first, second, year));
  scan(dayFirst, ([, first, second, month, year]) => date(month, first, second, year));
  scan(YEAR, ([year]) => ({
    kind: 'year',
    value: Number(year),
    ok: edges.some((edge) => edge.startsWith(year)),
  }));

  // Every other number must equal a fact of its kind, read from the same strings the model got.
  const valueIn = (formatted: string) =>
    parseLocaleNumber(/\d(?:[.,]?\d)*/.exec(formatted)?.[0] ?? '', decimalComma);
  const known = numbers.flatMap((fact) =>
    [fact.formatted, fact.rounded].map((s) => ({
      kind: fact.kind,
      value: valueIn(s),
      raw: fact.raw,
    })),
  );
  const isFact = (kind: FactKind, value: number | null, sign: string) =>
    known.some(
      (fact) =>
        fact.kind === kind &&
        fact.value !== null &&
        value !== null &&
        Math.abs(fact.value - value) < 1e-6 &&
        (sign === '' || (sign === '-' ? fact.raw < 0 : fact.raw > 0)),
    );
  // "30 days" may repeat a period's length, or a number in how it was asked.
  const lengths = new Set(
    periods.flatMap((p) => [
      daysBetween(p.from, p.to) + 1,
      ...[...p.phrase.matchAll(/\d+/g)].map(Number),
    ]),
  );
  /** Classifies a number by what surrounds it, and checks it. */
  const judge = (
    value: number | null,
    around: Record<string, string | undefined>,
    sign: string,
  ): Omit<FoundNumber, 'text'> & { ok: boolean } => {
    const symbols = [around.before, around.after].filter((s) => s !== undefined);
    if (around.times !== undefined) return { kind: 'unsupported', value, ok: false };
    if (symbols.length > 0) {
      const right = symbols.every((symbol) => {
        const name = symbol.toLowerCase().replace(/\s/g, '');
        // A bare "$" is this dataset's currency only where it is the local one.
        if (name === '$') return currency === 'USD' || locale === 'es';
        return (CURRENCIES[name] ?? null) === currency;
      });
      return {
        kind: 'money',
        value,
        ok: right && around.percent === undefined && isFact('money', value, sign),
      };
    }
    if (around.percent !== undefined)
      return { kind: 'percent', value, ok: isFact('percent', value, sign) };
    if (around.duration !== undefined) {
      return { kind: 'duration', value, ok: value !== null && lengths.has(value) };
    }
    return { kind: 'count', value, ok: isFact('count', value, sign) };
  };
  /** A sign counts as one only where it can't be a dash between words or numbers. */
  const signBefore = (index: number) =>
    /(?:^|[\s(\u0000])([+-])\s?$/u.exec(text.slice(0, index))?.[1] ?? '';

  scan(IN_DIGITS, (match) => {
    const around = match.groups ?? {};
    const factor = around.multiplier
      ? (MULTIPLIERS[around.multiplier.toLowerCase().replace(/\s+/g, ' ')] ?? NaN)
      : 1;
    const digits = parseLocaleNumber(around.digits ?? '', decimalComma);
    return judge(digits === null ? null : digits * factor, around, signBefore(match.index ?? 0));
  });
  scan(WORDS[locale].never, () => ({ kind: 'unsupported', value: null, ok: false }));
  for (const [start, end, value] of wordNumbers(text, locale)) {
    const around = AFTER_WORDS.exec(text.slice(end));
    const length = around?.[0].length ?? 0;
    found.push({
      text: text.slice(start, end + length),
      ...judge(value, around?.groups ?? {}, ''),
    });
    blank(start, end + length);
  }
  // Anything else that Unicode calls a number: "½", "²", digits of other scripts.
  scan(/\p{N}+/gu, () => ({ kind: 'unsupported', value: null, ok: false }));

  return {
    ok: found.every((n) => n.ok),
    found: found.map(({ text: written, kind, value }) => ({ text: written, kind, value })),
    unknown: found.filter((n) => !n.ok).map((n) => n.text),
  };
}
