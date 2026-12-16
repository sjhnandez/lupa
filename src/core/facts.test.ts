import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { CATALOGS, CATEGORIES } from '@/data/catalog';

import { answer, generated } from '../../test/helpers/answers';
import { querySpecArb } from '../../test/helpers/spec-arbitrary';

import { addDays } from './dates';
import type { Facts } from './facts';
import { checkNumbers } from './numbers';
import type { Period, QuerySpec, View } from './spec';

const TODAY = '2026-12-16';
const thisMonth = { type: 'relative' as const, unit: 'month' as const, offset: 0, toDate: true };
const lastMonth = { type: 'relative' as const, unit: 'month' as const, offset: -1 };
const lastYear = { type: 'relative' as const, unit: 'year' as const, offset: -1 };
const facts = (spec: Omit<QuerySpec, 'v'>, locale: 'en' | 'es' = 'en', id: 'us' | 'co' = 'us') =>
  answer(id, TODAY, locale, { v: 1, ...spec }).facts;
const written = (f: Facts, label: string) => f.numbers.find((n) => n.label === label)?.formatted;

describe('buildFacts (plan 7.6)', () => {
  it('gives the sentence, the periods and every number of a breakdown', () => {
    const f = facts({
      filters: { direction: 'out', period: thisMonth },
      view: { kind: 'breakdown', metric: 'sum', by: 'parent_category', limit: 2 },
    });
    expect(f.question).toBe('Spending by category this month, the top 2.');
    expect(f.periods.map((p) => [p.phrase, p.from, p.to])).toEqual([
      ['this month', '2026-12-01', '2026-12-15'],
      [expect.any(String), '2026-11-01', '2026-11-15'],
    ]);
    expect(f.main).toMatchObject({ label: 'Total', kind: 'money' });
    expect(f.numbers.filter((n) => n.label.endsWith('share of the total'))).toHaveLength(3);
    const shares = f.numbers
      .filter((n) => n.label.endsWith('share of the total'))
      .map((n) => n.raw);
    expect(shares.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 10);
    expect(written(f, 'Money out')).toBe(f.main?.formatted);
  });

  it('leaves out the direction the filter excludes', () => {
    const view: View = { kind: 'total', metric: 'sum' };
    const labels = (direction?: 'in' | 'out') =>
      facts({
        filters: { period: thisMonth, ...(direction ? { direction } : {}) },
        view,
      }).numbers.map((n) => n.label);
    expect(labels('out')).not.toContain('Money in');
    expect(labels('in')).not.toContain('Money out');
    expect(labels()).toEqual(expect.arrayContaining(['Money in', 'Money out']));
  });

  it('notes a comparison still in progress, and one the data only partly covers', () => {
    const compare = (period: Period, other: Period, locale: 'en' | 'es' = 'en') =>
      facts({ filters: { period }, view: { kind: 'compare', metric: 'sum', with: other } }, locale)
        .notes;
    expect(compare(thisMonth, lastMonth)).toEqual([
      'One period is not over yet: the same days of each are compared.',
    ]);
    expect(compare({ ...lastYear, offset: 0 }, lastYear)).toContain(
      'Data starts on Jun 16, 2025: the comparison is incomplete.',
    );
    expect(compare({ ...lastYear, offset: 0 }, lastYear, 'es')).toContain(
      'Solo hay datos desde el 16 jun 2025: la comparación está incompleta.',
    );
    expect(compare(lastMonth, { ...lastMonth, offset: -2 })).toEqual([]);
  });

  it('notes a period that starts before the data, and one with none', () => {
    const view: View = { kind: 'total', metric: 'avg' };
    expect(facts({ filters: { period: lastYear }, view }).notes).toEqual([
      'Data starts on Jun 16, 2025: the period is incomplete.',
    ]);
    const empty = facts({ filters: { period: { type: 'last_n_days', n: 1 } }, view });
    expect(empty.notes).toEqual(['There is no data for this period.']);
    expect(empty.main).toBeNull();
    expect(facts({ filters: {}, view }).notes).toEqual([]);
  });

  it('signs changes and gives them as amounts and percentages', () => {
    const f = facts(
      {
        filters: { direction: 'out', categories: { include: ['groceries'] }, period: thisMonth },
        view: { kind: 'compare', metric: 'sum', with: lastMonth },
      },
      'es',
      'co',
    );
    const change = f.numbers.find((n) => n.label === 'Resultado: cambio');
    const relative = f.numbers.find((n) => n.label === 'Resultado: cambio en porcentaje');
    expect(change?.formatted).toMatch(/^[+-]\$/);
    expect(relative?.formatted).toMatch(/^[+-][\d.,]+%$/);
    expect(Math.sign(change?.raw ?? 0)).toBe(Math.sign(relative?.raw ?? 0));
  });

  it('names merchants, and gives a long trend only its extremes and average', () => {
    const list = facts({ filters: { merchants: { exclude: ['us_heb'] } }, view: { kind: 'list' } });
    expect(list.phrases).toContain('H-E-B');
    expect(list.numbers.length).toBeLessThan(20);
    const days = facts({ filters: {}, view: { kind: 'trend', metric: 'sum', bucket: 'day' } });
    expect(days.numbers.map((n) => n.label.split(':')[0])).toEqual(
      expect.arrayContaining(['Average per day', 'Highest', 'Lowest']),
    );
    expect(days.numbers).toHaveLength(6);
  });
});

describe('a trend with months cut short', () => {
  const trend = (amounts: [string, number][], locale: 'en' | 'es' = 'en') => {
    const rows = amounts.map(([postedOn, amountMinor], i) => ({
      id: `t${String(i)}`,
      datasetId: 'us' as const,
      accountId: 'us_credit',
      postedOn,
      merchantId: 'us_heb',
      descriptor: 'H-E-B',
      amountMinor,
      categoryId: 'groceries',
      kind: 'purchase' as const,
      refTxnId: null,
    }));
    const spec: QuerySpec = {
      v: 1,
      filters: { period: { ...thisMonth, offset: -2, span: 3 } },
      view: { kind: 'trend', metric: 'sum', bucket: 'month' },
    };
    return answer('us', TODAY, locale, spec, rows).facts;
  };
  const extremes = (f: Facts) =>
    f.numbers.filter((n) => /^(High|Low)est/.test(n.label)).map((n) => [n.label, n.raw]);

  it('can be highest in one, never lowest, and says which are incomplete', () => {
    const high = trend([
      ['2026-10-05', -1000],
      ['2026-11-05', -2000],
      ['2026-12-05', -9000],
    ]);
    expect(extremes(high)).toEqual([
      ['Highest: December', 9000],
      ['Lowest: October', 1000],
    ]);
    expect(high.notes).toEqual(['Only some of the days count in: December.']);
    const low = trend([
      ['2026-10-05', -3000],
      ['2026-11-05', -2000],
      ['2026-12-05', -100],
    ]);
    expect(extremes(low)).toEqual([
      ['Highest: October', 3000],
      ['Lowest: November', 2000],
    ]);
    expect(trend([], 'es').notes).toEqual(['Solo cuentan algunos de los días de: diciembre.']);
  });
});

describe('the facts and the numbers check agree', () => {
  const specs = (id: 'us' | 'co') =>
    querySpecArb({
      categories: CATEGORIES.map((c) => c.id),
      merchants: CATALOGS[id].merchants.slice(0, 60).map((m) => m.id),
      accounts: CATALOGS[id].accounts.map((a) => a.id),
      dates: { from: addDays(TODAY, -600), to: addDays(TODAY, 30) },
      maxAmount: id === 'us' ? 400 : 800_000,
      filterPercent: 12,
    });
  const anyAnswer = fc
    .constantFrom('us' as const, 'co' as const)
    .chain((id) =>
      fc.tuple(fc.constant(id), specs(id), fc.constantFrom('en' as const, 'es' as const)),
    );

  it('every string the model is given verifies, in either language and currency', () => {
    fc.assert(
      fc.property(anyAnswer, ([id, spec, locale]) => {
        const { facts: f } = answer(id, TODAY, locale, spec, generated(id, TODAY));
        const said = [
          ...f.numbers.flatMap((n) => [n.formatted, n.rounded]),
          ...f.periods.flatMap((p) => [p.phrase, p.label]),
          ...f.phrases,
          ...f.notes,
          f.question,
        ];
        for (const text of said) {
          expect(checkNumbers(`Hm: ${text}.`, f), `${locale} ${id}: ${text}`).toMatchObject({
            ok: true,
          });
        }
        expect(checkNumbers(said.join('; '), f).unknown).toEqual([]);
      }),
      { numRuns: 300 },
    );
  });

  it('a number with one digit changed does not', () => {
    let changed = 0;
    fc.assert(
      fc.property(
        anyAnswer,
        fc.nat(),
        fc.nat(),
        fc.integer({ min: 1, max: 9 }),
        ([id, spec, locale], which, where, by) => {
          const { facts: f } = answer(id, TODAY, locale, spec, generated(id, TODAY));
          const fact = f.numbers[which % f.numbers.length];
          if (!fact) return;
          const positions = [...fact.formatted.matchAll(/\d/g)].map((m) => m.index);
          const at = positions[where % positions.length] ?? 0;
          const digit = (Number(fact.formatted[at]) + by) % 10;
          const wrong = `${fact.formatted.slice(0, at)}${String(digit)}${fact.formatted.slice(at + 1)}`;
          // Skip the rare change that lands on another fact.
          const bare = (text: string) =>
            text
              .replace(/^[+-]/, '')
              .replace(/[^\d%]/g, '')
              .replace(/^0+(?=\d)/, '');
          const decimals = (text: string) => /[.,]\d{1,2}(?=%|$)/.exec(text)?.[0] ?? '';
          const same = f.numbers.some(
            (n) =>
              n.kind === fact.kind &&
              [n.formatted, n.rounded].some(
                (s) =>
                  bare(s) === bare(wrong) ||
                  Number(bare(s)) === Number(bare(wrong.replace(decimals(wrong), ''))),
              ),
          );
          if (same) return;
          changed += 1;
          expect(checkNumbers(wrong, f).ok, `${fact.formatted} as ${wrong}`).toBe(false);
        },
      ),
      { numRuns: 400 },
    );
    expect(changed).toBeGreaterThan(250);
  });
});
