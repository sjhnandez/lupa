import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { CATALOGS, CATEGORIES } from '@/data/catalog';

import { answer, generated } from '../../test/helpers/answers';
import { propertyRuns } from '../../test/helpers/runs';
import { querySpecArb } from '../../test/helpers/spec-arbitrary';

import { addDays } from './dates';
import type { Facts } from './facts';
import { checkNumbers, parseLocaleNumber } from './numbers';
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

  it('says so when one side of a comparison has no data, or both', () => {
    const april = (year: number): Period => ({
      type: 'range',
      from: `${String(year)}-04-01`,
      to: `${String(year)}-04-30`,
    });
    const view: View = { kind: 'compare', metric: 'sum', with: april(2025) };
    const f = facts({ filters: { direction: 'out', period: april(2026) }, view });
    expect(f.notes).toEqual([
      'No data, so there is no comparison: the period from April 1 to April 30, 2025.',
    ]);
    expect(f.numbers.map((n) => n.label)).toEqual(['Result', 'Money out', 'Transactions']);
    const spanish = facts(
      { filters: { period: april(2025) }, view: { ...view, with: april(2026) } },
      'es',
    );
    expect(spanish.notes[0]).toMatch(
      /^Sin datos, así que no hay comparación: el periodo del 1 de abril/,
    );
    const neither = { type: 'last_n_days' as const, n: 1 };
    expect(facts({ filters: { period: neither }, view }).notes).toEqual([
      'There is no data to compare yet.',
    ]);
  });

  it('says the same days are compared only when they are', () => {
    const week: Period = { type: 'relative', unit: 'week', offset: 0, toDate: true };
    const view: View = { kind: 'compare', metric: 'sum', with: thisMonth };
    expect(facts({ filters: { period: week }, view }).notes).toEqual([
      'One of the periods is not over yet: only its days so far count.',
    ]);
  });

  it('never calls an average or the largest transaction a total', () => {
    const labels = (view: View) =>
      facts({ filters: { direction: 'out', period: lastMonth }, view });
    const avg = labels({ kind: 'breakdown', metric: 'avg', by: 'category' });
    expect(avg.main?.label).toBe('Overall average per transaction');
    const max = labels({ kind: 'trend', metric: 'max', bucket: 'month' });
    expect(max.main).toBeNull();
    expect(max.numbers[0]?.label).toBe('Average of the largest transaction of each month');
    const averages = labels({ kind: 'trend', metric: 'avg', bucket: 'week' });
    expect(averages.numbers[0]?.label).toBe('Average of the weekly averages');
    expect(labels({ kind: 'trend', metric: 'count', bucket: 'day' }).main?.label).toBe(
      'Average per day',
    );
  });

  it('has one previous period in a comparison: the one compared', () => {
    const yearAgo: Period = { type: 'relative', unit: 'month', offset: -12 };
    const f = facts({
      filters: { direction: 'out', period: thisMonth },
      view: { kind: 'compare', metric: 'sum', with: yearAgo },
    });
    expect(f.numbers.filter((n) => n.label.includes('previous'))).toHaveLength(1);
    expect(f.periods.map((p) => p.from)).toEqual(['2026-12-01', '2025-12-01']);
  });

  it('leaves the tiles out of a comparison that was cut shorter than them', () => {
    const f = facts({
      filters: { period: lastMonth },
      view: { kind: 'compare', metric: 'sum', with: thisMonth },
    });
    expect(f.numbers.map((n) => n.label)).not.toContain('Money out');
  });

  it('does not say "Money out: $0.00" of refunds', () => {
    const f = facts({
      filters: { kinds: ['refund'], period: { type: 'last_n_days', n: 90 } },
      view: { kind: 'total', metric: 'count' },
    });
    expect(f.numbers.map((n) => n.label)).toContain('Money in');
    expect(f.numbers.map((n) => n.label)).not.toContain('Money out');
  });

  it('knows the days it names, written any way', () => {
    const trend = facts({
      filters: { period: thisMonth },
      view: { kind: 'trend', metric: 'sum', bucket: 'day' },
    });
    expect(trend.dates).toContain('2026-12-05');
    expect(checkNumbers('It peaked on December 5, 2026.', trend).ok).toBe(true);
    const list = facts({ filters: { period: lastMonth }, view: { kind: 'list', limit: 1 } });
    const [day = ''] = list.dates;
    expect(list.numbers.map((n) => n.label)).toContainEqual(
      expect.stringMatching(/, Nov \d+, 2026$/),
    );
    expect(checkNumbers(`The last was on November ${String(Number(day.slice(8)))}.`, list).ok).toBe(
      true,
    );
  });

  it('holds the numbers of the question itself', () => {
    const f = facts({
      filters: {
        amount: { min: 25, max: 80.5 },
        text: '5',
        period: { type: 'range', from: '2027-01-01' },
      },
      view: { kind: 'list', limit: 7 },
    });
    expect(written(f, 'Filter: smallest amount')).toBe('$25');
    expect(written(f, 'Filter: largest amount')).toBe('$80.50');
    expect(written(f, 'Most results asked for')).toBe('7');
    expect(checkNumbers(f.question, f).unknown).toEqual([]);
    expect(checkNumbers('You spent $5.', f).ok).toBe(false);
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
  /** Seconds of work: the default limit of 5 fails on a busy machine. */
  const SLOW = { timeout: 60_000 };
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

  it('every string the model is given verifies, in either language and currency', SLOW, () => {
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
      { numRuns: propertyRuns(150) },
    );
  });

  it('a number with one digit changed does not', SLOW, () => {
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
          const valueOf = (text: string) =>
            parseLocaleNumber(/\d[\d.,]*/.exec(text)?.[0] ?? '', locale === 'es' && id === 'co');
          const same = f.numbers.some(
            (n) =>
              n.kind === fact.kind &&
              [n.formatted, n.rounded].some((s) => valueOf(s) === valueOf(wrong)),
          );
          if (same) return;
          changed += 1;
          expect(checkNumbers(wrong, f).ok, `${fact.formatted} as ${wrong}`).toBe(false);
        },
      ),
      { numRuns: propertyRuns(400) },
    );
    expect(changed).toBeGreaterThan(propertyRuns(400) * 0.6);
  });
});
