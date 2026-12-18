import { CATALOGS, LONG_TAIL } from '../catalog/index.ts';
import type { DatasetId, NamedMerchant } from '../catalog/types.ts';

import {
  addDays,
  datesBetween,
  daysBetween,
  daysInMonth,
  parseDate,
  previousMonth,
  weekday,
} from '../../core/dates.ts';
import { must } from '../../core/must.ts';
import {
  MONTH_FACTORS,
  PROFILES,
  WEEKDAY_FACTORS,
  type AccountRole,
  type Profile,
} from './profiles.ts';
import { hashString, Stream } from './random.ts';

/**
 * `generateDay(datasetId, date)` (plan 6.4, ADR 0003): one day of one dataset's transactions, as a
 * pure function of its arguments. Rows come in two parts:
 *
 * - **Base rows** (pay, bills, events, everyday spending, duplicated charges) depend only on the
 *   day, so their ids are stable.
 * - **Derived rows** come after them: the card payment on the 20th, which sums the previous month's
 *   card activity, and refunds, which recompute the base rows of the 20 days before.
 *
 * Results are memoized; the cache holds values the function would compute anyway.
 */

/**
 * Bump this whenever any day's output changes: profiles, catalog amounts or order, the long tail,
 * or this file. Stored days were materialized by one version, and derived rows (refunds, card
 * payments) recompute earlier days, so materialization (M1.3) rebuilds the window when it
 * changes. A test pins a fingerprint of the output to this number.
 */
export const GENERATOR_VERSION = 1;

export type Kind = 'purchase' | 'refund' | 'income' | 'transfer' | 'fee' | 'interest';

export type Transaction = {
  /** `txn_<dataset>_<yyyymmdd>_<nn>`, numbered from 01 within the day. */
  id: string;
  datasetId: DatasetId;
  accountId: string;
  postedOn: string;
  merchantId: string;
  descriptor: string;
  /** Signed minor units: money out is negative. */
  amountMinor: number;
  categoryId: string;
  kind: Kind;
  /** For a refund, the purchase it reverses. */
  refTxnId: string | null;
};

type Draft = Omit<Transaction, 'id'>;

/** Shopping's children: about 2% of their purchases are refunded (plan 6.4). */
export const SHOPPING = new Set(['clothing', 'electronics', 'home_goods', 'online_marketplaces']);
export const REFUND_CHANCE = 0.02;
export const REFUND_DELAY = { min: 3, max: 20 } as const;
export const DUPLICATE_CHANCE = 1 / 90;
export const DUPLICATE_REFUND_DELAY = { min: 2, max: 5 } as const;
/** Everyday categories that mostly stop at home while the person is away on the June trip. */
const LOCAL = new Set([
  'groceries',
  'coffee',
  'restaurants',
  'bars',
  'delivery',
  'ride_hailing',
  'fuel',
  'public_transit',
  'parking_tolls',
  'hair_beauty',
  'home_maintenance',
]);
const TAIL_SHARE = 0.5;
/** Purchases per trip day. Ride-hailing uses named merchants; the rest, the trip city's tail. */
const TRIP_RATES: [string, number][] = [
  ['restaurants', 1.6],
  ['coffee', 0.8],
  ['bars', 0.5],
  ['clothing', 0.2],
  ['ride_hailing', 0.7],
];
const HOLIDAY_GIFTS_PER_DAY = 0.45;
const HOLIDAY_CATEGORIES = [
  'online_marketplaces',
  'clothing',
  'home_goods',
  'electronics',
  'gifts_donations',
];
const HOLIDAY_WEIGHTS = [0.35, 0.25, 0.15, 0.1, 0.15];
const ZIPF_EXPONENT = 1.2;
const AMOUNT_SPREAD = 0.45;
/** At most this many purchases per everyday category per day. */
const PER_CATEGORY_CAP = 3;

const TEXT: Record<DatasetId, { refund: string; cardCredit: string; savingsCredit: string }> = {
  us: {
    refund: 'REFUND ',
    cardCredit: 'PAYMENT RECEIVED - THANK YOU',
    savingsCredit: 'TRANSFER FROM CHECKING 4821',
  },
  co: {
    refund: 'DEVOLUCION ',
    cardCredit: 'ABONO PAGO TARJETA',
    savingsCredit: 'TRASLADO DESDE AHORROS 4821',
  },
};
const REF_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

type Setup = {
  datasetId: DatasetId;
  profile: Profile;
  named: Map<string, NamedMerchant>;
  namedByCategory: Map<string, NamedMerchant[]>;
  tailByCategory: Map<string, NamedMerchant[]>;
  tripByCategory: Map<string, NamedMerchant[]>;
  stepMinor: number;
};

function groupByCategory(merchants: readonly NamedMerchant[]): Map<string, NamedMerchant[]> {
  const groups = new Map<string, NamedMerchant[]>();
  for (const merchant of merchants) {
    groups.set(merchant.categoryId, [...(groups.get(merchant.categoryId) ?? []), merchant]);
  }
  return groups;
}

const SETUPS = new Map<DatasetId, Setup>();

function setup(datasetId: DatasetId): Setup {
  let found = SETUPS.get(datasetId);
  if (!found) {
    const { merchants } = CATALOGS[datasetId];
    const tail = LONG_TAIL[datasetId];
    found = {
      datasetId,
      profile: PROFILES[datasetId],
      named: new Map(merchants.map((m) => [m.id, m])),
      namedByCategory: groupByCategory(merchants),
      tailByCategory: groupByCategory(tail.filter((m) => m.area === 'home')),
      tripByCategory: groupByCategory(tail.filter((m) => m.area === 'trip')),
      stepMinor: Math.round(PROFILES[datasetId].step * 100),
    };
    SETUPS.set(datasetId, found);
  }
  return found;
}

/** A catalog merchant by its slug; a profile that names a missing one is a bug. */
function merchant(s: Setup, slug: string): NamedMerchant {
  const found = s.named.get(`${s.datasetId}_${slug}`);
  if (!found) throw new Error(`Profile ${s.datasetId} names unknown merchant ${slug}`);
  return found;
}

/** Major units to minor units, rounded to the dataset's step and never below one step. */
function toMinor(s: Setup, major: number): number {
  return Math.max(s.stepMinor, Math.round((major * 100) / s.stepMinor) * s.stepMinor);
}

/** Lognormal around `typical` (its mean), kept within [0.2, 3.5] times it. */
function drawAround(stream: Stream, typical: number, spread = AMOUNT_SPREAD): number {
  const factor = Math.exp(spread * stream.normal() - (spread * spread) / 2);
  return typical * Math.min(3.5, Math.max(0.2, factor));
}

function descriptor(stream: Stream, m: NamedMerchant): string {
  const store = String(100 + ((hashString(m.id) + stream.int(0, 2) * 7919) % 9000));
  const ref = Array.from({ length: 6 }, () =>
    REF_CHARS.charAt(stream.int(0, REF_CHARS.length - 1)),
  ).join('');
  return m.descriptor.replace('{store}', store).replace('{ref}', ref);
}

function draft(
  s: Setup,
  stream: Stream,
  date: string,
  role: AccountRole,
  m: NamedMerchant,
  amountMinor: number,
  kind: Kind,
): Draft {
  return {
    datasetId: s.datasetId,
    accountId: s.profile.accounts[role],
    postedOn: date,
    merchantId: m.id,
    descriptor: descriptor(stream, m),
    amountMinor,
    categoryId: m.categoryId,
    kind,
    refTxnId: null,
  };
}

function txnId(datasetId: DatasetId, date: string, n: number): string {
  return `txn_${datasetId}_${date.replaceAll('-', '')}_${String(n).padStart(2, '0')}`;
}

/** The year's June trip: flights booked weeks ahead, then 5–7 days away (plan 6.4). */
export function tripFor(datasetId: DatasetId, year: number) {
  const stream = Stream.of(datasetId, year, 'trip');
  const depart = `${String(year)}-06-${String(stream.int(6, 20)).padStart(2, '0')}`;
  const nights = stream.int(4, 6);
  const booked = addDays(depart, -stream.int(21, 56));
  return { booked, depart, nights, back: addDays(depart, nights) };
}

/** The day in March of the year's large electronics purchase (plan 6.4). */
export function electronicsDayFor(datasetId: DatasetId, year: number): string {
  const day = Stream.of(datasetId, year, 'electronics').int(3, 28);
  return `${String(year)}-03-${String(day).padStart(2, '0')}`;
}

/** The day from the 5th to the 10th that a utility bills in a month (plan 6.4). */
export function utilityDayFor(datasetId: DatasetId, year: number, month: number, slug: string) {
  return 5 + Stream.of(datasetId, year, month, slug, 'bill-day').int(0, 5);
}

/** The streaming price in force on `date`: it rises every 1 February (plan 6.4). */
export function streamingPrice(typical: number, step: number, date: string): number {
  const { year, month } = parseDate(date);
  const priceYear = month >= 2 ? year : year - 1;
  return typical + step * (priceYear - 2026);
}

export function isPayday(datasetId: DatasetId, date: string): boolean {
  const { pay } = PROFILES[datasetId];
  const { year, month, day } = parseDate(date);
  if (pay.schedule === 'quincena') return day === 15 || day === daysInMonth(year, month);
  return ((daysBetween(pay.anchor, date) % 14) + 14) % 14 === 0;
}

type BaseDay = { rows: Transaction[]; duplicates: Set<string> };

const BASE_CACHE = new Map<string, BaseDay>();
const REFUND_CACHE = new Map<string, Draft[]>();
const CACHE_LIMIT = 20_000;

/** Empties the memo caches; tests use it to check that cold and warm results agree. */
export function clearGeneratorCaches(): void {
  BASE_CACHE.clear();
  REFUND_CACHE.clear();
}

function remember<T>(cache: Map<string, T>, key: string, value: T): T {
  if (cache.size >= CACHE_LIMIT) cache.clear();
  cache.set(key, value);
  return value;
}

function chooseMerchant(s: Setup, stream: Stream, categoryId: string, trip: boolean) {
  if (trip) {
    const tripTail = s.tripByCategory.get(categoryId);
    if (tripTail) return stream.pick(tripTail);
  }
  const named = s.namedByCategory.get(categoryId) ?? [];
  const tail = s.tailByCategory.get(categoryId) ?? [];
  if (tail.length > 0 && (named.length === 0 || stream.chance(TAIL_SHARE)))
    return stream.pick(tail);
  if (named.length === 0) throw new Error(`No merchants for ${s.datasetId} ${categoryId}`);
  const weights = named.map((_, rank) => 1 / (rank + 1) ** ZIPF_EXPONENT);
  return must(named[stream.weighted(weights)], 'a weighted merchant');
}

function baseDay(datasetId: DatasetId, date: string): BaseDay {
  const key = `${datasetId}|${date}`;
  const cached = BASE_CACHE.get(key);
  if (cached) return cached;

  const s = setup(datasetId);
  const p = s.profile;
  const { year, month, day } = parseDate(date);
  const lastDay = daysInMonth(year, month);
  const dow = weekday(date);
  const stream = Stream.of(datasetId, date, 'base');
  const drafts: Draft[] = [];
  const add = (role: AccountRole, slug: string, amountMinor: number, kind: Kind) => {
    drafts.push(draft(s, stream, date, role, merchant(s, slug), amountMinor, kind));
  };

  // Income.
  if (isPayday(datasetId, date))
    add('checking', p.pay.merchant, toMinor(s, p.pay.amount), 'income');
  if (dow >= 1 && dow <= 5 && stream.chance(p.freelance.chance)) {
    const typical = merchant(s, p.freelance.merchant).typical;
    add('checking', p.freelance.merchant, toMinor(s, drawAround(stream, typical, 0.35)), 'income');
  }

  // Rent, utilities and monthly bills.
  if (day === 1) {
    add('checking', p.rent.merchant, -toMinor(s, p.rent.amount), 'purchase');
    if (p.rentTax) {
      add('checking', p.rentTax.merchant, -toMinor(s, p.rent.amount * p.rentTax.rate), 'fee');
    }
  }
  for (const utility of p.utilities) {
    if (day === utilityDayFor(datasetId, year, month, utility.merchant)) {
      const typical = merchant(s, utility.merchant).typical * (utility.seasonal[month - 1] ?? 1);
      add('checking', utility.merchant, -toMinor(s, drawAround(stream, typical, 0.12)), 'purchase');
    }
  }
  for (const bill of p.bills) {
    if (day === bill.day) {
      const m = merchant(s, bill.merchant);
      add(
        bill.account,
        bill.merchant,
        -toMinor(s, m.typical),
        m.categoryId === 'bank_fees' ? 'fee' : 'purchase',
      );
    }
  }
  for (const service of p.streaming) {
    if (day === service.day) {
      const typical = merchant(s, service.merchant).typical;
      const price =
        service.merchant === p.priceRise.merchant
          ? streamingPrice(typical, p.priceRise.step, date)
          : typical;
      add('credit', service.merchant, -toMinor(s, price), 'purchase');
    }
  }

  // Savings, interest and fees.
  if (day === p.savings.day) {
    add('checking', p.savings.merchant, -toMinor(s, p.savings.amount), 'transfer');
    add('savings', p.savings.merchant, toMinor(s, p.savings.amount), 'transfer');
    must(drafts.at(-1), 'the savings credit').descriptor = TEXT[datasetId].savingsCredit;
  }
  if (day === lastDay) {
    const typical = merchant(s, p.interest.merchant).typical;
    const growth = Math.max(0.5, 1 + 0.04 * ((year - 2025) * 12 + (month - 1)));
    add(
      'savings',
      p.interest.merchant,
      toMinor(s, drawAround(stream, typical * growth, 0.05)),
      'interest',
    );
    if (
      p.monthlyFee &&
      Stream.of(datasetId, year, month, 'monthly-fee').chance(p.monthlyFee.chance)
    ) {
      add(
        'checking',
        p.monthlyFee.merchant,
        -toMinor(s, merchant(s, p.monthlyFee.merchant).typical),
        'fee',
      );
    }
  }

  // Yearly events: the June trip and March's electronics purchase.
  const trip = tripFor(datasetId, year);
  const onTrip = date >= trip.depart && date <= trip.back;
  if (date === trip.booked) {
    const flight = stream.pick(p.trip.flights);
    add(
      'credit',
      flight,
      -toMinor(s, drawAround(stream, merchant(s, flight).typical * 2, 0.2)),
      'purchase',
    );
  }
  if (date === trip.depart) {
    const lodging = stream.pick(p.trip.lodging);
    add(
      'credit',
      lodging,
      -toMinor(s, drawAround(stream, p.trip.nightly * trip.nights, 0.15)),
      'purchase',
    );
    if (p.trip.carRental && stream.chance(0.6)) {
      const days = trip.nights + 1;
      const typical = merchant(s, p.trip.carRental).typical * (days / 3);
      add('credit', p.trip.carRental, -toMinor(s, drawAround(stream, typical, 0.15)), 'purchase');
    }
  }
  if (date === electronicsDayFor(datasetId, year)) {
    const store = stream.pick(p.electronics.merchants);
    const amount = p.electronics.min + stream.next() * (p.electronics.max - p.electronics.min);
    add('credit', store, -toMinor(s, amount), 'purchase');
  }

  // Everyday spending.
  const everydayStart = drafts.length;
  const everyday = Stream.of(datasetId, date, 'everyday');
  for (const [categoryId, rate] of Object.entries(p.everyday)) {
    let lambda =
      rate *
      (WEEKDAY_FACTORS[categoryId]?.[dow] ?? 1) *
      (MONTH_FACTORS[categoryId]?.[month - 1] ?? 1);
    if (onTrip && LOCAL.has(categoryId)) lambda *= 0.15;
    const count = Math.min(everyday.poisson(lambda), PER_CATEGORY_CAP);
    for (let i = 0; i < count; i += 1) {
      const m = chooseMerchant(s, everyday, categoryId, false);
      const role: AccountRole = everyday.chance(p.creditShare) ? 'credit' : 'checking';
      const typical = m.typical * p.everydayScale * (p.categoryScale?.[categoryId] ?? 1);
      drafts.push(
        draft(s, everyday, date, role, m, -toMinor(s, drawAround(everyday, typical)), 'purchase'),
      );
    }
  }
  if (onTrip) {
    const away = Stream.of(datasetId, date, 'trip-days');
    for (const [categoryId, lambda] of TRIP_RATES) {
      if (categoryId !== 'ride_hailing' && !s.tripByCategory.has(categoryId)) continue;
      const count = Math.min(away.poisson(lambda), PER_CATEGORY_CAP);
      for (let i = 0; i < count; i += 1) {
        const m = chooseMerchant(s, away, categoryId, true);
        drafts.push(
          draft(s, away, date, 'credit', m, -toMinor(s, drawAround(away, m.typical)), 'purchase'),
        );
      }
    }
  }

  // Holiday shopping: gifts bought from 1 to 23 December, on top of December's higher rates.
  if (month === 12 && day <= 23) {
    const holiday = Stream.of(datasetId, date, 'holiday');
    const count = Math.min(holiday.poisson(HOLIDAY_GIFTS_PER_DAY), PER_CATEGORY_CAP);
    for (let i = 0; i < count; i += 1) {
      const categoryId = must(HOLIDAY_CATEGORIES[holiday.weighted(HOLIDAY_WEIGHTS)], 'a category');
      const m = chooseMerchant(s, holiday, categoryId, false);
      const typical = m.typical * p.everydayScale * (p.categoryScale?.[categoryId] ?? 1);
      const role: AccountRole = holiday.chance(p.creditShare) ? 'credit' : 'checking';
      drafts.push(
        draft(s, holiday, date, role, m, -toMinor(s, drawAround(holiday, typical)), 'purchase'),
      );
    }
  }

  // About every 90 days, one everyday charge posts twice.
  const duplicateAt = new Set<number>();
  const corrections = Stream.of(datasetId, date, 'duplicate');
  if (drafts.length > everydayStart && corrections.chance(DUPLICATE_CHANCE)) {
    const index = corrections.int(everydayStart, drafts.length - 1);
    drafts.splice(index + 1, 0, { ...must(drafts[index], 'the duplicated draft') });
    duplicateAt.add(index + 1);
  }

  const rows = drafts.map((d, i) => ({ id: txnId(datasetId, date, i + 1), ...d }));
  const duplicates = new Set([...duplicateAt].map((i) => must(rows[i], 'a duplicate').id));
  return remember(BASE_CACHE, key, { rows, duplicates });
}

/** Refunds that post on `date`, found by recomputing the base rows of the days before. */
function refundsOn(datasetId: DatasetId, date: string): Draft[] {
  const key = `${datasetId}|${date}`;
  const cached = REFUND_CACHE.get(key);
  if (cached) return cached;
  const refunds: Draft[] = [];
  for (let back: number = REFUND_DELAY.max; back >= DUPLICATE_REFUND_DELAY.min; back -= 1) {
    const earlier = baseDay(datasetId, addDays(date, -back));
    for (const row of earlier.rows) {
      let refundMinor = 0;
      if (earlier.duplicates.has(row.id)) {
        const stream = Stream.of(row.id, 'duplicate-refund');
        if (stream.int(DUPLICATE_REFUND_DELAY.min, DUPLICATE_REFUND_DELAY.max) === back) {
          refundMinor = -row.amountMinor;
        }
      } else if (row.kind === 'purchase' && SHOPPING.has(row.categoryId)) {
        const stream = Stream.of(row.id, 'refund');
        if (
          stream.chance(REFUND_CHANCE) &&
          stream.int(REFUND_DELAY.min, REFUND_DELAY.max) === back
        ) {
          const share = stream.chance(0.7) ? 1 : 0.4 + 0.5 * stream.next();
          const stepMinor = setup(datasetId).stepMinor;
          refundMinor = Math.max(
            stepMinor,
            Math.floor((-row.amountMinor * share) / stepMinor) * stepMinor,
          );
        }
      }
      if (refundMinor > 0) {
        refunds.push({
          datasetId,
          accountId: row.accountId,
          postedOn: date,
          merchantId: row.merchantId,
          descriptor: `${TEXT[datasetId].refund}${row.descriptor}`,
          amountMinor: refundMinor,
          categoryId: 'refunds',
          kind: 'refund',
          refTxnId: row.id,
        });
      }
    }
  }
  return remember(REFUND_CACHE, key, refunds);
}

/**
 * The previous calendar month's card activity, net (purchases, fees, refunds; not payments), as
 * a positive amount to pay. Zero if there was none.
 */
export function cardStatementMinor(datasetId: DatasetId, date: string): number {
  const credit = PROFILES[datasetId].accounts.credit;
  const { from, to } = previousMonth(date);
  let total = 0;
  for (const day of datesBetween(from, to)) {
    for (const row of [...baseDay(datasetId, day).rows, ...refundsOn(datasetId, day)]) {
      if (row.accountId === credit && row.kind !== 'transfer') total += row.amountMinor;
    }
  }
  return Math.max(0, -total);
}

export function generateDay(datasetId: DatasetId, date: string): Transaction[] {
  parseDate(date);
  const s = setup(datasetId);
  const p = s.profile;
  const base = baseDay(datasetId, date).rows;
  const derived: Draft[] = [];
  if (parseDate(date).day === p.cardPayment.day) {
    const owed = cardStatementMinor(datasetId, date);
    if (owed > 0) {
      const stream = Stream.of(datasetId, date, 'card-payment');
      const m = merchant(s, p.cardPayment.merchant);
      derived.push(draft(s, stream, date, 'checking', m, -owed, 'transfer'));
      derived.push({
        ...draft(s, stream, date, 'credit', m, owed, 'transfer'),
        descriptor: TEXT[datasetId].cardCredit,
      });
    }
  }
  derived.push(...refundsOn(datasetId, date));
  return [
    ...base.map((row) => ({ ...row })),
    ...derived.map((d, i) => ({ id: txnId(datasetId, date, base.length + i + 1), ...d })),
  ];
}

/** Every transaction from `from` to `to`, inclusive, in date order. */
export function generateRange(datasetId: DatasetId, from: string, to: string): Transaction[] {
  return datesBetween(from, to).flatMap((date) => generateDay(datasetId, date));
}
