import type { DatasetId } from '../catalog/types.ts';

/**
 * What each dataset's person earns, pays and buys (plan 6.1, 6.4). Merchant ids are catalog
 * slugs without the dataset prefix; amounts are in major units. The generator reads these; the
 * catalog's `typical` amounts fill in where a profile gives none.
 */

export type AccountRole = 'checking' | 'credit' | 'savings';

export type Bill = { merchant: string; day: number; account: AccountRole };

export type Profile = {
  /** Rounding step for drawn amounts, in major units: cents for USD, 100 pesos for COP. */
  step: number;
  accounts: Record<AccountRole, string>;
  pay:
    | { merchant: string; amount: number; schedule: 'biweekly'; anchor: string }
    | { merchant: string; amount: number; schedule: 'quincena' };
  /** Occasional freelance income: the chance on each weekday. */
  freelance: { merchant: string; chance: number };
  rent: { merchant: string; amount: number };
  /** Billed on a day from the 5th to the 10th; `seasonal` scales the typical amount by month. */
  utilities: { merchant: string; seasonal: readonly number[] }[];
  /** Monthly, fixed day, the catalog's typical amount. */
  bills: Bill[];
  streaming: { merchant: string; day: number }[];
  /**
   * Every 1 February this service's price rises by `step` (major units). The catalog's typical
   * amount is its price from 1 February 2026.
   */
  priceRise: { merchant: string; step: number };
  savings: { merchant: string; amount: number; day: 16 };
  cardPayment: { merchant: string; day: 20 };
  /** Interest paid on savings on the last day of the month, growing slowly with the balance. */
  interest: { merchant: string };
  /** A checking fee charged on the last day of some months. */
  monthlyFee?: { merchant: string; chance: number };
  /** Colombia's 4x1000 tax, charged with the rent. */
  rentTax?: { merchant: string; rate: number };
  /** Share of everyday purchases on the credit card; the rest are on checking. */
  creditShare: number;
  /** Expected purchases per day, by child category. */
  everyday: Record<string, number>;
  /**
   * Everyday amounts are drawn around the merchant's typical amount times this, so the person's
   * spending stays near their income; `categoryScale` adjusts single categories further.
   */
  everydayScale: number;
  categoryScale?: Record<string, number>;
  trip: { flights: string[]; lodging: string[]; carRental?: string; nightly: number };
  electronics: { merchants: string[]; min: number; max: number };
};

/** Multipliers by weekday (Sunday first) for categories whose rhythm follows the week. */
export const WEEKDAY_FACTORS: Record<string, readonly number[]> = {
  restaurants: [1.3, 0.8, 0.8, 0.9, 1.0, 1.4, 1.5],
  bars: [0.6, 0.3, 0.4, 0.6, 1.0, 2.2, 2.4],
  coffee: [0.6, 1.15, 1.15, 1.15, 1.15, 1.1, 0.7],
  groceries: [1.3, 0.85, 0.85, 0.85, 0.85, 0.95, 1.5],
  delivery: [1.3, 0.9, 0.9, 0.9, 1.0, 1.2, 1.1],
  movies_events: [1.2, 0.5, 0.5, 0.7, 0.9, 1.6, 1.8],
};

/** Multipliers by month (January first). Shopping rises in December (plan 6.4). */
export const MONTH_FACTORS: Record<string, readonly number[]> = {
  clothing: [0.8, 0.8, 0.9, 1.0, 1.0, 1.0, 1.0, 1.1, 1.0, 1.0, 1.2, 1.8],
  home_goods: [0.9, 0.9, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.1, 1.6],
  online_marketplaces: [0.9, 0.9, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.4, 1.9],
  electronics: [0.8, 0.8, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.3, 1.5],
  gifts_donations: [0.6, 1.2, 0.8, 0.8, 1.0, 0.9, 0.8, 0.8, 0.8, 0.9, 1.2, 4.0],
  restaurants: [0.85, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.05, 1.25],
  bars: [0.7, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.05, 1.3],
  movies_events: [0.9, 1.0, 1.0, 1.0, 1.0, 1.0, 1.1, 1.0, 1.0, 1.0, 1.0, 1.3],
};

const FLAT = [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1];

export const PROFILES: Record<DatasetId, Profile> = {
  us: {
    step: 0.01,
    accounts: { checking: 'us_checking', credit: 'us_credit', savings: 'us_savings' },
    pay: { merchant: 'employer', amount: 2450, schedule: 'biweekly', anchor: '2025-01-03' },
    freelance: { merchant: 'freelance_client', chance: 1 / 40 },
    rent: { merchant: 'greystar', amount: 1650 },
    utilities: [
      {
        merchant: 'austin_energy',
        seasonal: [0.8, 0.75, 0.75, 0.85, 1.0, 1.35, 1.6, 1.65, 1.4, 1.0, 0.8, 0.85],
      },
      {
        merchant: 'austin_water',
        seasonal: [0.85, 0.85, 0.9, 0.95, 1.05, 1.2, 1.3, 1.3, 1.15, 1.0, 0.9, 0.85],
      },
      {
        merchant: 'texas_gas',
        seasonal: [1.8, 1.6, 1.2, 0.9, 0.7, 0.6, 0.55, 0.55, 0.6, 0.8, 1.2, 1.6],
      },
    ],
    bills: [
      { merchant: 'google_fiber', day: 3, account: 'credit' },
      { merchant: 'lifetime', day: 7, account: 'credit' },
      { merchant: 'tmobile', day: 12, account: 'credit' },
      { merchant: 'geico', day: 18, account: 'credit' },
      { merchant: 'lemonade', day: 25, account: 'credit' },
    ],
    streaming: [
      { merchant: 'netflix', day: 8 },
      { merchant: 'spotify', day: 14 },
      { merchant: 'max', day: 22 },
      { merchant: 'youtube_premium', day: 27 },
    ],
    priceRise: { merchant: 'netflix', step: 1 },
    savings: { merchant: 'savings_transfer', amount: 300, day: 16 },
    cardPayment: { merchant: 'card_payment', day: 20 },
    interest: { merchant: 'savings_interest' },
    monthlyFee: { merchant: 'monthly_fee', chance: 0.25 },
    creditShare: 0.8,
    everyday: {
      groceries: 0.45,
      restaurants: 0.7,
      coffee: 1.3,
      delivery: 0.16,
      bars: 0.18,
      ride_hailing: 0.38,
      fuel: 0.13,
      parking_tolls: 0.22,
      public_transit: 0.2,
      clothing: 0.06,
      home_goods: 0.06,
      online_marketplaces: 0.24,
      electronics: 0.012,
      pharmacy: 0.1,
      doctor: 0.02,
      hair_beauty: 0.05,
      gifts_donations: 0.04,
      movies_events: 0.07,
      games: 0.04,
      books: 0.04,
      courses: 0.004,
      home_maintenance: 0.05,
      travel_other: 0.006,
    },
    everydayScale: 0.75,
    trip: {
      flights: ['southwest', 'american', 'united', 'delta'],
      lodging: ['airbnb', 'marriott', 'hilton', 'booking'],
      carRental: 'hertz',
      nightly: 190,
    },
    electronics: { merchants: ['best_buy', 'apple_store', 'micro_center'], min: 1100, max: 1900 },
  },
  co: {
    step: 100,
    accounts: { checking: 'co_checking', credit: 'co_credit', savings: 'co_savings' },
    pay: { merchant: 'employer', amount: 2_900_000, schedule: 'quincena' },
    freelance: { merchant: 'freelance_client', chance: 1 / 50 },
    rent: { merchant: 'inmobiliaria', amount: 1_600_000 },
    utilities: [
      {
        merchant: 'air_e',
        seasonal: [1.0, 1.0, 1.05, 1.1, 1.1, 1.05, 1.05, 1.1, 1.1, 1.0, 0.95, 1.0],
      },
      { merchant: 'triple_a', seasonal: FLAT },
      { merchant: 'gases_caribe', seasonal: FLAT },
    ],
    bills: [
      { merchant: 'claro', day: 3, account: 'checking' },
      { merchant: 'cuota_manejo', day: 5, account: 'credit' },
      { merchant: 'smart_fit', day: 7, account: 'credit' },
      { merchant: 'wom', day: 12, account: 'credit' },
      { merchant: 'colsanitas', day: 18, account: 'checking' },
    ],
    streaming: [
      { merchant: 'netflix', day: 8 },
      { merchant: 'spotify', day: 14 },
      { merchant: 'disney_plus', day: 21 },
      { merchant: 'prime_video', day: 26 },
    ],
    priceRise: { merchant: 'netflix', step: 2000 },
    savings: { merchant: 'ahorro_programado', amount: 300_000, day: 16 },
    cardPayment: { merchant: 'pago_tarjeta', day: 20 },
    interest: { merchant: 'rendimientos' },
    rentTax: { merchant: 'gmf', rate: 0.004 },
    creditShare: 0.45,
    everyday: {
      groceries: 0.42,
      restaurants: 0.65,
      coffee: 0.9,
      delivery: 0.22,
      bars: 0.16,
      ride_hailing: 0.55,
      fuel: 0.12,
      parking_tolls: 0.2,
      public_transit: 0.3,
      clothing: 0.07,
      home_goods: 0.08,
      online_marketplaces: 0.16,
      electronics: 0.008,
      pharmacy: 0.13,
      doctor: 0.02,
      hair_beauty: 0.08,
      gifts_donations: 0.04,
      movies_events: 0.06,
      games: 0.02,
      books: 0.02,
      courses: 0.003,
      home_maintenance: 0.05,
      travel_other: 0.006,
    },
    everydayScale: 0.5,
    categoryScale: { home_goods: 0.6, courses: 0.6 },
    trip: {
      flights: ['avianca', 'wingo', 'latam', 'jetsmart'],
      lodging: ['airbnb', 'booking', 'estelar', 'decameron'],
      nightly: 380_000,
    },
    electronics: {
      merchants: ['alkosto', 'ktronix', 'ishop', 'samsung'],
      min: 3_200_000,
      max: 5_800_000,
    },
  },
};
