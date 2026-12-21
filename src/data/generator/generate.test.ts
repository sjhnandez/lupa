import * as fc from 'fast-check';
import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { allMerchants, CATALOGS, CHILD_IDS, DATASET_IDS, LONG_TAIL } from '@/data/catalog';
import type { DatasetId } from '@/data/catalog';

import { addDays, daysBetween, parseDate, weekday } from '../../core/dates';
import {
  clearGeneratorCaches,
  electronicsDayFor,
  GENERATOR_VERSION,
  generateDay,
  generateRange,
  isPayday,
  SHOPPING,
  streamingPrice,
  tripFor,
  utilityDayFor,
  type Transaction,
} from './generate';
import { PROFILES } from './profiles';

const START = '2024-01-01';
const SPAN_DAYS = 7 * 365;
const DAILY_MAX = 30;
const STEP_MINOR: Record<DatasetId, number> = { us: 1, co: 10_000 };

const anyDataset = fc.constantFrom<DatasetId>(...DATASET_IDS);
const anyDate = fc.integer({ min: 0, max: SPAN_DAYS }).map((n) => addDays(START, n));

function window(datasetId: DatasetId, end: string): Transaction[] {
  return generateRange(datasetId, addDays(end, -547), end);
}

const slug = (datasetId: DatasetId, s: string) => `${datasetId}_${s}`;
const dateOfId = (id: string) => {
  const digits = /^txn_[a-z]+_(\d{4})(\d{2})(\d{2})_\d{2}$/.exec(id);
  if (!digits) throw new Error(`bad id ${id}`);
  return `${digits[1]}-${digits[2]}-${digits[3]}`;
};

/** The invariants every generated day must keep (plan 6.4). */
function checkDay(datasetId: DatasetId, date: string, rows: Transaction[]): void {
  const accounts = new Set(CATALOGS[datasetId].accounts.map((a) => a.id));
  const merchants = new Set(allMerchants(datasetId).map((m) => m.id));
  expect(rows.length).toBeLessThanOrEqual(DAILY_MAX);
  rows.forEach((row, i) => {
    // Ids: txn_<dataset>_<yyyymmdd>_<nn>, numbered from 01 without gaps.
    expect(row.id).toBe(
      `txn_${datasetId}_${date.replaceAll('-', '')}_${String(i + 1).padStart(2, '0')}`,
    );
    expect(row.datasetId).toBe(datasetId);
    expect(row.postedOn).toBe(date);
    // References.
    expect(accounts, row.id).toContain(row.accountId);
    expect(merchants, row.id).toContain(row.merchantId);
    expect(CHILD_IDS, row.id).toContain(row.categoryId);
    // Signs match kinds; amounts are whole steps.
    expect(Number.isInteger(row.amountMinor)).toBe(true);
    if (row.kind === 'purchase' || row.kind === 'fee') expect(row.amountMinor).toBeLessThan(0);
    if (row.kind === 'refund' || row.kind === 'income' || row.kind === 'interest') {
      expect(row.amountMinor).toBeGreaterThan(0);
    }
    expect(Math.abs(row.amountMinor) % STEP_MINOR[datasetId]).toBe(0);
    expect(row.amountMinor).not.toBe(0);
    expect(row.refTxnId === null).toBe(row.kind !== 'refund');
  });
  // Transfers between the person's own accounts balance within the day.
  const transfers = rows.filter((r) => r.kind === 'transfer');
  expect(transfers.reduce((sum, r) => sum + r.amountMinor, 0)).toBe(0);
  // Every refund reverses a purchase 2–20 days earlier, for no more than its amount.
  for (const refund of rows.filter((r) => r.kind === 'refund')) {
    const refDate = dateOfId(refund.refTxnId ?? '');
    expect(daysBetween(refDate, date)).toBeGreaterThanOrEqual(2);
    expect(daysBetween(refDate, date)).toBeLessThanOrEqual(20);
    const original = generateDay(datasetId, refDate).find((r) => r.id === refund.refTxnId);
    expect(original?.kind).toBe('purchase');
    expect(refund.amountMinor).toBeLessThanOrEqual(-(original?.amountMinor ?? 0));
    expect(refund.accountId).toBe(original?.accountId);
    expect(refund.merchantId).toBe(original?.merchantId);
    expect(refund.categoryId).toBe('refunds');
  }
}

describe('generateDay (plan 6.4)', () => {
  it('is deterministic: the same day, whether computed cold, warm or inside any range', async () => {
    await fc.assert(
      fc.property(
        anyDataset,
        anyDate,
        fc.integer({ min: 0, max: 30 }),
        (datasetId, date, before) => {
          const warm = generateDay(datasetId, date);
          expect(generateDay(datasetId, date)).toEqual(warm);
          clearGeneratorCaches();
          expect(generateDay(datasetId, date)).toEqual(warm);
          clearGeneratorCaches();
          const inRange = generateRange(datasetId, addDays(date, -before), addDays(date, 3));
          expect(inRange.filter((r) => r.postedOn === date)).toEqual(warm);
        },
      ),
      { numRuns: 60 },
    );
  });

  it('keeps every invariant on any day', async () => {
    await fc.assert(
      fc.property(anyDataset, anyDate, (datasetId, date) => {
        checkDay(datasetId, date, generateDay(datasetId, date));
      }),
      { numRuns: 300 },
    );
  });

  it('returns copies, so callers cannot change what later calls return', () => {
    const first = generateDay('us', '2026-12-01');
    (first[0] as Transaction).amountMinor = 1;
    expect(generateDay('us', '2026-12-01')[0]?.amountMinor).not.toBe(1);
  });

  it('rejects a date that is not a calendar date', () => {
    expect(() => generateDay('us', '2026-02-30')).toThrow(/calendar/);
  });
});

describe.each(DATASET_IDS)('a 548-day window of %s', (datasetId) => {
  const ends = ['2025-12-31', '2026-12-12', '2027-06-30'];

  it.each(ends)('ending %s has 2,500–3,200 transactions, each day within bounds', (end) => {
    const rows = window(datasetId, end);
    expect(rows.length).toBeGreaterThanOrEqual(2500);
    expect(rows.length).toBeLessThanOrEqual(3200);
    expect(new Set(rows.map((r) => r.id)).size).toBe(rows.length);
  });

  it('keeps every invariant on every day', () => {
    const end = '2026-12-12';
    const rows = window(datasetId, end);
    const byDay = Map.groupBy(rows, (r) => r.postedOn);
    for (const [date, dayRows] of byDay) checkDay(datasetId, date, dayRows);
  });

  it('spends close to what it earns', () => {
    const rows = window(datasetId, '2026-12-12');
    const spent = -rows
      .filter((r) => r.amountMinor < 0 && r.kind !== 'transfer')
      .reduce((sum, r) => sum + r.amountMinor, 0);
    const earned = rows
      .filter((r) => r.kind === 'income')
      .reduce((sum, r) => sum + r.amountMinor, 0);
    expect(spent / earned).toBeGreaterThan(0.85);
    expect(spent / earned).toBeLessThan(1.05);
  });

  it('uses most of the long tail, each merchant a few times', () => {
    const rows = window(datasetId, '2026-12-12');
    const home = LONG_TAIL[datasetId].filter((m) => m.area === 'home');
    const uses = new Map(home.map((m) => [m.id, 0]));
    for (const r of rows)
      if (uses.has(r.merchantId)) uses.set(r.merchantId, (uses.get(r.merchantId) ?? 0) + 1);
    const counts = [...uses.values()];
    expect(counts.filter((n) => n > 0).length / home.length).toBeGreaterThan(0.75);
    expect(Math.max(...counts)).toBeLessThan(15);
  });
});

describe.each(DATASET_IDS)('calendar rules of %s, over 2025–2026', (datasetId) => {
  const profile = PROFILES[datasetId];
  const rows = generateRange(datasetId, '2025-01-01', '2026-12-31');
  const months = Array.from(
    { length: 24 },
    (_, i) => `${String(2025 + Math.floor(i / 12))}-${String((i % 12) + 1).padStart(2, '0')}`,
  );
  const of = (merchantSlug: string) =>
    rows.filter((r) => r.merchantId === slug(datasetId, merchantSlug));
  const toMinor = (major: number) => Math.round(major * 100);

  it('pays on paydays only, the net salary into checking', () => {
    const pay = of(profile.pay.merchant);
    expect(pay.length).toBeGreaterThan(40);
    for (const r of pay) {
      expect(isPayday(datasetId, r.postedOn)).toBe(true);
      expect(r).toMatchObject({
        kind: 'income',
        amountMinor: toMinor(profile.pay.amount),
        accountId: profile.accounts.checking,
      });
    }
    if (profile.pay.schedule === 'biweekly') {
      for (const r of pay) expect(weekday(r.postedOn)).toBe(5);
      pay.slice(1).forEach((r, i) => {
        expect(daysBetween(pay[i]?.postedOn ?? '', r.postedOn)).toBe(14);
      });
    } else {
      expect(pay).toHaveLength(48);
      for (const r of pay) {
        const { year, month, day } = parseDate(r.postedOn);
        expect(
          day === 15 || addDays(r.postedOn, 1).endsWith('-01'),
          `${String(year)}-${String(month)}`,
        ).toBe(true);
      }
    }
  });

  it('pays rent on the 1st of every month, from checking', () => {
    const rent = of(profile.rent.merchant);
    expect(rent.map((r) => r.postedOn)).toEqual(months.map((m) => `${m}-01`));
    for (const r of rent) expect(r.amountMinor).toBe(-toMinor(profile.rent.amount));
  });

  it('bills each utility once a month, between the 5th and the 10th', () => {
    for (const utility of profile.utilities) {
      const bills = of(utility.merchant);
      expect(bills.map((r) => r.postedOn.slice(0, 7))).toEqual(months);
      for (const r of bills) {
        const { year, month, day } = parseDate(r.postedOn);
        expect(day).toBeGreaterThanOrEqual(5);
        expect(day).toBeLessThanOrEqual(10);
        expect(day).toBe(utilityDayFor(datasetId, year, month, utility.merchant));
      }
    }
  });

  it('charges phone, internet, the gym and the other bills monthly on fixed days', () => {
    for (const bill of profile.bills) {
      const charges = of(bill.merchant).filter((r) => r.kind !== 'refund');
      expect(charges.map((r) => r.postedOn)).toEqual(
        months.map((m) => `${m}-${String(bill.day).padStart(2, '0')}`),
      );
    }
  });

  it('charges streaming on fixed days, and one price rises every 1 February', () => {
    for (const service of profile.streaming) {
      const charges = of(service.merchant).filter((r) => r.kind === 'purchase');
      expect(charges.map((r) => r.postedOn)).toEqual(
        months.map((m) => `${m}-${String(service.day).padStart(2, '0')}`),
      );
    }
    const rising = of(profile.priceRise.merchant).filter((r) => r.kind === 'purchase');
    const priceIn = (month: string) =>
      -(rising.find((r) => r.postedOn.startsWith(month))?.amountMinor ?? 0);
    expect(priceIn('2026-02') - priceIn('2026-01')).toBe(toMinor(profile.priceRise.step));
    expect(priceIn('2026-12')).toBe(priceIn('2026-02'));
    expect(streamingPrice(10, 1, '2027-01-31')).toBe(10);
    expect(streamingPrice(10, 1, '2027-02-01')).toBe(11);
  });

  it('moves savings on the 16th, from checking to savings', () => {
    const legs = rows.filter(
      (r) => r.kind === 'transfer' && r.merchantId === slug(datasetId, profile.savings.merchant),
    );
    expect(legs).toHaveLength(48);
    for (const r of legs) expect(r.postedOn.endsWith('-16')).toBe(true);
    expect(
      legs
        .filter((r) => r.accountId === profile.accounts.checking)
        .every((r) => r.amountMinor === -toMinor(profile.savings.amount)),
    ).toBe(true);
    expect(
      legs
        .filter((r) => r.accountId === profile.accounts.savings)
        .every((r) => r.amountMinor === toMinor(profile.savings.amount)),
    ).toBe(true);
  });

  it("pays the card on the 20th from checking, exactly the previous month's card activity", () => {
    const payments = rows.filter(
      (r) =>
        r.kind === 'transfer' && r.merchantId === slug(datasetId, profile.cardPayment.merchant),
    );
    expect(payments.filter((r) => r.accountId === profile.accounts.checking)).toHaveLength(24);
    for (const payment of payments.filter((r) => r.accountId === profile.accounts.checking)) {
      expect(payment.postedOn.endsWith('-20')).toBe(true);
      const { year, month } = parseDate(payment.postedOn);
      const prev =
        month === 1
          ? `${String(year - 1)}-12`
          : `${String(year)}-${String(month - 1).padStart(2, '0')}`;
      const from = `${prev}-01`;
      const to = addDays(`${payment.postedOn.slice(0, 7)}-01`, -1);
      const activity = generateRange(datasetId, from, to)
        .filter((r) => r.accountId === profile.accounts.credit && r.kind !== 'transfer')
        .reduce((sum, r) => sum + r.amountMinor, 0);
      expect(payment.amountMinor).toBe(activity);
      const credit = payments.find(
        (r) => r.postedOn === payment.postedOn && r.accountId === profile.accounts.credit,
      );
      expect(credit?.amountMinor).toBe(-activity);
    }
  });

  it('pays interest on savings at the end of every month', () => {
    const interest = rows.filter((r) => r.kind === 'interest');
    expect(interest).toHaveLength(24);
    for (const r of interest) {
      expect(r.accountId).toBe(profile.accounts.savings);
      expect(addDays(r.postedOn, 1).endsWith('-01')).toBe(true);
    }
  });
});

describe.each(DATASET_IDS)('yearly events of %s', (datasetId) => {
  const profile = PROFILES[datasetId];
  const tripMerchants = new Set(
    LONG_TAIL[datasetId].filter((m) => m.area === 'trip').map((m) => m.id),
  );

  it.each([2025, 2026, 2027])(
    'takes a June trip in %i: flights booked ahead, lodging, meals away',
    (year) => {
      const trip = tripFor(datasetId, year);
      expect(trip.depart.slice(0, 7)).toBe(`${String(year)}-06`);
      expect(daysBetween(trip.booked, trip.depart)).toBeGreaterThanOrEqual(21);
      expect(daysBetween(trip.booked, trip.depart)).toBeLessThanOrEqual(56);
      const flights = generateDay(datasetId, trip.booked).filter((r) => r.categoryId === 'flights');
      expect(flights).toHaveLength(1);
      expect(generateDay(datasetId, trip.depart).some((r) => r.categoryId === 'lodging')).toBe(
        true,
      );
      const year_ = generateRange(datasetId, `${String(year)}-01-01`, `${String(year)}-12-31`);
      const away = year_.filter((r) => r.kind === 'purchase' && tripMerchants.has(r.merchantId));
      expect(away.length).toBeGreaterThanOrEqual(4);
      for (const r of away) {
        expect(r.postedOn >= trip.depart && r.postedOn <= trip.back, r.id).toBe(true);
      }
    },
  );

  it.each([2025, 2026, 2027])('buys one large electronics item every March (%i)', (year) => {
    const march = generateRange(datasetId, `${String(year)}-03-01`, `${String(year)}-03-31`);
    const large = march.filter(
      (r) =>
        r.categoryId === 'electronics' &&
        r.kind === 'purchase' &&
        -r.amountMinor >= profile.electronics.min * 100,
    );
    expect(large).toHaveLength(1);
    expect(large[0]?.postedOn).toBe(electronicsDayFor(datasetId, year));
    expect(-(large[0]?.amountMinor ?? 0)).toBeLessThanOrEqual(profile.electronics.max * 100);
  });

  it('spends more on shopping in December', () => {
    const rows = generateRange(datasetId, '2025-01-01', '2026-12-31');
    const shopping = (month: string) =>
      -rows
        .filter(
          (r) =>
            r.postedOn.startsWith(month) && SHOPPING.has(r.categoryId) && r.kind === 'purchase',
        )
        .reduce((sum, r) => sum + r.amountMinor, 0);
    for (const year of ['2025', '2026']) {
      const ordinary = ['04', '05', '07', '08', '09', '10'].map((m) => shopping(`${year}-${m}`));
      const average = ordinary.reduce((a, b) => a + b, 0) / ordinary.length;
      expect(shopping(`${year}-12`)).toBeGreaterThan(1.3 * average);
    }
  });
});

describe.each(DATASET_IDS)('the trip city of %s', (datasetId) => {
  it('sees every one of its merchants over six years', () => {
    const rows = generateRange(datasetId, '2024-01-01', '2029-12-31');
    const used = new Set(rows.map((r) => r.merchantId));
    for (const m of LONG_TAIL[datasetId].filter((t) => t.area === 'trip')) {
      expect(used.has(m.id), m.name).toBe(true);
    }
  });
});

describe('descriptors', () => {
  it('are printable ASCII on every kind of row, which text search relies on', () => {
    for (const id of DATASET_IDS) {
      const rows = generateRange(id, '2025-06-16', '2026-12-15');
      expect(new Set(rows.map((r) => r.kind)).size).toBe(6);
      expect(rows.filter((r) => !/^[\x20-\x7e]+$/.test(r.descriptor))).toEqual([]);
    }
  });
});

describe('GENERATOR_VERSION', () => {
  // Stored days carry the version that generated them (M1.3). If this fingerprint changes,
  // the output changed: bump GENERATOR_VERSION and update both values here.
  it('matches a fingerprint of the output', () => {
    const output = DATASET_IDS.map((id) => generateRange(id, '2026-01-01', '2026-03-31'));
    const fingerprint = createHash('sha256')
      .update(JSON.stringify(output))
      .digest('hex')
      .slice(0, 16);
    expect({ version: GENERATOR_VERSION, fingerprint }).toEqual({
      version: 1,
      fingerprint: '27cf10d2a3c23733',
    });
  });
});

describe.each(DATASET_IDS)('corrections in %s, over six years', (datasetId) => {
  const rows = generateRange(datasetId, '2024-01-01', '2029-12-31');
  const byId = new Map(rows.map((r) => [r.id, r]));
  const refunds = rows.filter((r) => r.kind === 'refund');
  const isDuplicateRefund = (refund: Transaction) => {
    const original = byId.get(refund.refTxnId ?? '');
    const before = rows[rows.indexOf(original as Transaction) - 1];
    return (
      before !== undefined &&
      before.postedOn === original?.postedOn &&
      before.merchantId === original.merchantId &&
      before.amountMinor === original.amountMinor &&
      before.descriptor === original.descriptor
    );
  };

  it('refunds about 2% of shopping purchases, 3–20 days later', () => {
    const shopping = rows.filter((r) => r.kind === 'purchase' && SHOPPING.has(r.categoryId));
    const shoppingRefunds = refunds.filter(
      (r) => byId.has(r.refTxnId ?? '') && !isDuplicateRefund(r),
    );
    const rate = shoppingRefunds.length / shopping.length;
    expect(rate).toBeGreaterThan(0.01);
    expect(rate).toBeLessThan(0.03);
    for (const refund of shoppingRefunds) {
      const original = byId.get(refund.refTxnId ?? '') as Transaction;
      expect(SHOPPING.has(original.categoryId)).toBe(true);
      expect(daysBetween(original.postedOn, refund.postedOn)).toBeGreaterThanOrEqual(3);
    }
  });

  it('duplicates a charge about every 90 days and refunds it in full 2–5 days later', () => {
    const duplicates = refunds.filter((r) => byId.has(r.refTxnId ?? '') && isDuplicateRefund(r));
    const days = daysBetween('2024-01-01', '2029-12-31') + 1;
    expect(duplicates.length).toBeGreaterThan(days / 90 / 2);
    expect(duplicates.length).toBeLessThan((days / 90) * 2);
    for (const refund of duplicates) {
      const original = byId.get(refund.refTxnId ?? '') as Transaction;
      expect(refund.amountMinor).toBe(-original.amountMinor);
      const delay = daysBetween(original.postedOn, refund.postedOn);
      expect(delay).toBeGreaterThanOrEqual(2);
      expect(delay).toBeLessThanOrEqual(5);
    }
  });
});
