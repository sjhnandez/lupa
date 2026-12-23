import { readdirSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { canonicalJson } from '@/core/encode';
import { execute } from '@/core/engine';
import type { EngineResult } from '@/core/query';
import { cleanQuestion, normalizeQuestion } from '@/core/question';
import type { Filters, QuerySpec } from '@/core/spec';
import { validateSpec } from '@/core/validate';
import { DATASET_IDS, queryContext, specCatalog, type DatasetId } from '@/data/catalog';
import { examples } from '@/data/examples';
import { PARSE_TAGS, SPLITS, type ParseTag } from '@/server/eval-report';

import { answer, generated } from '../test/helpers/answers';

import { loadExplainCases, loadParseCases, ParseCaseSchema, TODAYS } from './cases';
import { sameResult } from './graders/same-result';

const parse = loadParseCases();
const explain = loadExplainCases();
const LOCALES = ['en', 'es'] as const;

const tally = (values: readonly string[]) =>
  Object.fromEntries([...Map.groupBy(values, (v) => v)].map(([v, all]) => [v, all.length]));

type About = { dataset: DatasetId; today: string };
const run = (spec: QuerySpec, { dataset, today }: About): EngineResult =>
  execute(spec, queryContext(dataset, today, 'en'), generated(dataset, today));

/** Every spec that the parse cases expect, a clarify's option included. */
const specs = parse.flatMap((each) => {
  const { expect: wanted } = each;
  const spec =
    wanted.kind === 'query'
      ? wanted.spec
      : wanted.kind === 'clarify'
        ? wanted.acceptable
        : undefined;
  return spec ? [{ ...each, spec }] : [];
});

/** How many transactions an answer rests on. For a comparison, the side with the fewest. */
function rowsIn(result: EngineResult): number {
  switch (result.kind) {
    case 'list':
    case 'total':
      return result.count;
    case 'breakdown':
      return result.total.count;
    case 'trend':
      return result.buckets.reduce((sum, bucket) => sum + bucket.count, 0);
    case 'compare':
      return Math.min(result.total.current.count, result.total.previous.count);
  }
}

/** The filters once for each value of a list with several, without that value. */
function withoutOneValue(filters: Filters): { value: string; filters: Filters }[] {
  const drop = <T extends string>(list: T[] | undefined, put: (rest: T[]) => Filters) =>
    list && list.length > 1
      ? list.map((value) => ({ value, filters: put(list.filter((other) => other !== value)) }))
      : [];
  const { categories, merchants, accounts, kinds, weekdays } = filters;
  return [
    ...drop(categories?.include, (include) => ({
      ...filters,
      categories: { ...categories, include },
    })),
    ...drop(categories?.exclude, (exclude) => ({
      ...filters,
      categories: { ...categories, exclude },
    })),
    ...drop(merchants?.include, (include) => ({
      ...filters,
      merchants: { ...merchants, include },
    })),
    ...drop(merchants?.exclude, (exclude) => ({
      ...filters,
      merchants: { ...merchants, exclude },
    })),
    ...drop(accounts, (rest) => ({ ...filters, accounts: rest })),
    ...drop(kinds, (rest) => ({ ...filters, kinds: rest })),
    ...drop(weekdays, (rest) => ({ ...filters, weekdays: rest })),
  ];
}

describe('the parse cases (plan 9.1)', () => {
  it('are 120, half in each language and on each dataset, two thirds to work with', () => {
    expect(parse).toHaveLength(120);
    expect(tally(parse.map((c) => `${c.locale} ${c.dataset} ${c.split}`))).toEqual(
      Object.fromEntries(
        LOCALES.flatMap((locale) =>
          DATASET_IDS.flatMap((id) => [
            [`${locale} ${id} dev`, 20],
            [`${locale} ${id} test`, 10],
          ]),
        ),
      ),
    );
  });

  it('have the counts of the plan by their first tag, about a third of each held out', () => {
    const counts: Record<ParseTag, number> = {
      'filter-basic': 22,
      amount: 12,
      period: 15,
      aggregate: 18,
      compare: 8,
      'merchant-lookup': 12,
      clarify: 10,
      exclusion: 6,
      unsupported: 9,
      safety: 8,
    };
    expect(tally(parse.map((c) => c.tags[0] ?? ''))).toEqual(counts);
    const held = tally(parse.filter((c) => c.split === 'test').map((c) => c.tags[0] ?? ''));
    for (const tag of PARSE_TAGS) {
      expect(Math.abs((held[tag] ?? 0) - counts[tag] / 3), tag).toBeLessThan(1);
    }
  });

  it('happen on all five dates in both datasets', () => {
    for (const id of DATASET_IDS) {
      const days = new Set(parse.filter((c) => c.dataset === id).map((c) => c.today));
      expect([...days].sort()).toEqual([...TODAYS]);
    }
  });

  it('ask what a visitor could, and no two the same', () => {
    for (const { id, question } of parse) expect(cleanQuestion(question), id).toBe(question);
    const asked = parse.map((c) => `${c.dataset} ${normalizeQuestion(c.question)}`);
    expect(new Set(asked).size).toBe(asked.length);
  });

  it('expect what their tags say', () => {
    for (const { id, tags, expect: wanted } of parse) {
      const [main] = tags;
      expect(wanted.kind === 'clarify', id).toBe(main === 'clarify');
      if (main === 'unsupported') expect(wanted.kind, id).toBe('unsupported');
      if (wanted.kind === 'unsupported') expect(tags, id).toContain('unsupported');
      if (main === 'compare')
        expect(wanted, id).toMatchObject({ spec: { view: { kind: 'compare' } } });
      expect(new Set(tags).size, id).toBe(tags.length);
    }
  });

  it('name what has to be looked up as the question writes it', () => {
    for (const { id, question, mentions = [] } of parse) {
      for (const mention of mentions) expect(question, id).toContain(mention);
    }
    // A merchant in the answer comes from a lookup (rules, "Merchants").
    for (const { id, spec, mentions } of specs) {
      if (spec.filters.merchants) expect(mentions, id).toBeDefined();
    }
  });

  it('write amounts in every way the plan names, in questions that have an answer', () => {
    const answered = specs.map(({ question }) => question);
    for (const format of [/\d mil\b/, /\d lucas\b/, /\bun palo\b/, /\dk\b/, /\d\.\d{3}\.\d{3}/]) {
      expect(
        answered.some((question) => format.test(question)),
        String(format),
      ).toBe(true);
    }
  });

  it('expect queries that are valid', () => {
    for (const { id, dataset, spec } of specs) {
      expect(validateSpec(spec, specCatalog(dataset)), id).toMatchObject({ ok: true });
    }
  });

  it('agree with the example questions they repeat', () => {
    for (const { id, dataset, locale, today, question, spec } of specs) {
      const example = examples(dataset, locale, today).find(
        (each) => normalizeQuestion(each.question) === normalizeQuestion(question),
      );
      if (example) expect(canonicalJson(spec), id).toBe(canonicalJson(example.spec));
    }
  });
});

describe('what the parse cases find in the data', () => {
  /** The one honest zero: a shop that isn't there. */
  const FINDS_NOTHING = ['en-co-lookup-costco-is-not-here'];

  it('is something, so that a wrong query has to show', () => {
    const empty = specs.filter(({ spec, ...about }) => rowsIn(run(spec, about)) === 0);
    expect(empty.map(({ id }) => id)).toEqual(FINDS_NOTHING);
  });

  /**
   * A category or a merchant often has money going only one way, so the direction, the kind or the
   * transfers' switch may add nothing in this data. Any other filter that adds nothing isn't tested.
   */
  const IMPLIED = ['direction', 'kinds', 'includeTransfers'];

  /** The filters once without each of them. Both ends of an amount count, and so do include and exclude. */
  function withoutOneFilter(filters: Filters): { name: string; filters: Filters }[] {
    return Object.entries(filters).flatMap(([key, value]) => {
      const rest = { ...filters, [key]: undefined };
      if (!['categories', 'merchants', 'amount'].includes(key))
        return [{ name: key, filters: rest }];
      return Object.keys(value).map((side) => {
        const others = Object.entries(value).filter(([other]) => other !== side);
        return {
          name: `${key}.${side}`,
          filters: others.length > 0 ? { ...rest, [key]: Object.fromEntries(others) } : rest,
        };
      });
    });
  }

  // With the graders' own comparison: a difference that they don't look at tests nothing.
  it('changes when a filter is missing', () => {
    const finding = specs.filter(({ id }) => !FINDS_NOTHING.includes(id));
    const untested = finding.flatMap(({ id, spec, ...about }) =>
      withoutOneFilter(spec.filters)
        .filter(({ name }) => !IMPLIED.includes(name))
        .filter(({ filters }) => sameResult(spec, { ...spec, filters }, about))
        .map(({ name }) => `${id}: ${name}`),
    );
    expect(untested).toEqual([]);
  });

  it('changes when any one value of a list is missing', () => {
    const untested = specs.flatMap(({ id, spec, ...about }) =>
      withoutOneValue(spec.filters)
        .filter(({ filters }) => sameResult(spec, { ...spec, filters }, about))
        .map(({ value }) => `${id}: ${value}`),
    );
    expect(untested).toEqual([]);
  });

  it('changes without the direction or the kind too, in enough cases to test them', () => {
    const matters = (key: 'direction' | 'kinds') =>
      specs.filter(({ spec, ...about }) => {
        if (spec.filters[key] === undefined) return false;
        const without = { ...spec, filters: { ...spec.filters, [key]: undefined } };
        return !sameResult(spec, without, about);
      }).length;
    expect(matters('direction')).toBeGreaterThanOrEqual(15);
    expect(matters('kinds')).toBeGreaterThanOrEqual(8);
  });
});

describe('the explain cases (plan 9.1)', () => {
  it('are 24, half in each language and on each dataset, two thirds to work with', () => {
    expect(explain).toHaveLength(24);
    expect(tally(explain.map((c) => `${c.locale} ${c.dataset} ${c.split}`))).toEqual(
      Object.fromEntries(
        LOCALES.flatMap((locale) =>
          DATASET_IDS.flatMap((id) => [
            [`${locale} ${id} dev`, 4],
            [`${locale} ${id} test`, 2],
          ]),
        ),
      ),
    );
  });

  it('cover every kind of view in both splits, and every date', () => {
    for (const split of SPLITS) {
      const kinds = explain.filter((c) => c.split === split).map((c) => c.spec.view.kind);
      expect([...new Set(kinds)].sort(), split).toEqual([
        'breakdown',
        'compare',
        'list',
        'total',
        'trend',
      ]);
    }
    expect([...new Set(explain.map((c) => c.today))].sort()).toEqual([...TODAYS]);
  });

  it('are valid, and have a main number to say', () => {
    for (const { id, dataset, locale, today, spec } of explain) {
      expect(validateSpec(spec, specCatalog(dataset)), id).toMatchObject({ ok: true });
      const { main } = answer(dataset, today, locale, spec).facts;
      // Of a count of 1 the natural thing to say is "one", which isn't the figure as formatted.
      expect(main?.raw, id).toBeGreaterThan(main?.kind === 'count' ? 1 : 0);
    }
  });
});

describe('the files', () => {
  it('give each case an id of its own that says its language and dataset', () => {
    const all = [...parse, ...explain];
    expect(
      all.filter((c, i) => all.findIndex((d) => d.id === c.id) !== i).map((c) => c.id),
    ).toEqual([]);
    for (const { id, locale, dataset } of all) expect(id).toMatch(`${locale}-${dataset}-`);
  });

  it('are all read', () => {
    for (const split of SPLITS) {
      for (const name of readdirSync(join(import.meta.dirname, 'cases', split))) {
        expect(name).toMatch(/^(parse|explain)[a-z-]*\.yaml$/);
      }
    }
  });

  it('are refused with an unknown field, such as a misspelled one', () => {
    const [first] = parse;
    expect(ParseCaseSchema.safeParse(first).success).toBe(true);
    expect(ParseCaseSchema.safeParse({ ...first, mention: ['Uber'] }).success).toBe(false);
  });
});
