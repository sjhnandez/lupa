# The data

Every transaction in Lupa is made up. A pure function writes each day for two invented people, and the
database keeps the last year and a half of those days. This page explains what that function does, what
it guarantees, and how to look at a day or write it again. The reasons behind the design are in
[ADR 0003](adr/0003-synthetic-deterministic-data.md).

| What                                                | Where                                                                 |
| --------------------------------------------------- | --------------------------------------------------------------------- |
| Accounts, categories and merchants                  | [`src/data/catalog/`](../src/data/catalog/index.ts)                   |
| Pay, bills, habits and yearly events of each person | [`src/data/generator/profiles.ts`](../src/data/generator/profiles.ts) |
| The function that writes a day                      | [`src/data/generator/generate.ts`](../src/data/generator/generate.ts) |
| Its random numbers                                  | [`src/data/generator/random.ts`](../src/data/generator/random.ts)     |
| Storing days in Postgres                            | [`src/data/materialize.ts`](../src/data/materialize.ts)               |
| The tables                                          | [`src/db/schema.ts`](../src/db/schema.ts)                             |

## Two people

|                            | `us`                         | `co`                                                       |
| -------------------------- | ---------------------------- | ---------------------------------------------------------- |
| City                       | Austin                       | Barranquilla                                               |
| Currency                   | US dollars, with cents       | Colombian pesos, in steps of 100                           |
| Time zone                  | America/Chicago              | America/Bogota                                             |
| Week starts                | Sunday                       | Monday                                                     |
| Everyday account           | Checking ••4821              | Ahorros ••4821                                             |
| Credit card                | ••9034                       | ••9034                                                     |
| Savings                    | Savings ••1177               | Ahorro programado ••1177                                   |
| Pay                        | USD 2,450 every other Friday | COP 2,900,000 on the 15th and on the last day of the month |
| Rent, on the 1st           | USD 1,650                    | COP 1,600,000                                              |
| Everyday purchases by card | 80%                          | 45%                                                        |

Amounts are stored as whole minor units, cents in both currencies, and money out is negative.

## Categories

There are two levels. Transactions carry a child category, and a filter on a parent covers all its
children.

| Parent          | Children                                                                            |
| --------------- | ----------------------------------------------------------------------------------- |
| `food`          | `groceries`, `restaurants`, `coffee`, `delivery`, `bars`                            |
| `transport`     | `ride_hailing`, `fuel`, `public_transit`, `parking_tolls`                           |
| `housing`       | `rent`, `electricity`, `water`, `gas_utility`, `internet_phone`, `home_maintenance` |
| `shopping`      | `clothing`, `electronics`, `home_goods`, `online_marketplaces`                      |
| `health`        | `pharmacy`, `doctor`, `gym`, `insurance`                                            |
| `entertainment` | `streaming`, `movies_events`, `games`                                               |
| `travel`        | `flights`, `lodging`, `travel_other`                                                |
| `education`     | `courses`, `books`                                                                  |
| `personal`      | `hair_beauty`, `gifts_donations`                                                    |
| `fees`          | `bank_fees`, `interest_charged`                                                     |
| `income`        | `salary`, `freelance`, `refunds`, `interest_earned`                                 |
| `transfers`     | `card_payment`, `savings_transfer`                                                  |

## Merchants

- **Named merchants** are real names that make the data feel familiar: 181 for `us` and 149 for `co`.
  Each has a typical amount and a bank descriptor, and many have other names people use for them. A
  descriptor looks like
  `TST* TORCHYS TACOS 4312`.
- **The long tail** is 500 small shops per dataset, built from templates like "Panadería {name}". They
  take half the everyday purchases in the categories that have them, so each appears only a few times.
  Finding one by name is a real search problem, which is their purpose. Sixteen of them are in the city
  of the June trip and appear only then.
- **Ids never change,** because links hold them: `us_starbucks`, `co_lt_panaderia_don_tono`.

## How a day is written

`generateDay(datasetId, date)` depends on its two arguments and nothing else. It reads no clock and no
database, and it doesn't matter which other days were written, or in what order.

**The random numbers are repeatable.** Each comes from a named stream, such as
`us|2026-12-01|everyday`. The n-th number of a stream depends only on its name and on n.

**Rows come in two steps:**

1. **Base rows** need only the day itself: pay, rent, bills, everyday purchases, yearly events and the
   occasional double charge.
2. **Derived rows** look back at the base rows of earlier days: refunds look 2 to 20 days back, and the
   card payment adds up the month before, refunds included. Refunds never look at derived rows, so the
   function can't go in circles.

### The month

| Day                  | Austin                                                    | Barranquilla                           |
| -------------------- | --------------------------------------------------------- | -------------------------------------- |
| 1                    | Greystar (rent)                                           | Inmobiliaria Caribe (rent), GMF 4x1000 |
| 3                    | Google Fiber                                              | Claro                                  |
| 5                    |                                                           | Cuota de manejo                        |
| 7                    | Life Time                                                 | Smart Fit                              |
| 8                    | Netflix                                                   | Netflix                                |
| 12                   | T-Mobile                                                  | WOM                                    |
| 14                   | Spotify                                                   | Spotify                                |
| 16                   | Transfer to savings                                       | Traslado a ahorro programado           |
| 18                   | GEICO                                                     | Colsanitas                             |
| 20                   | Credit card payment                                       | Pago tarjeta de crédito                |
| 21                   |                                                           | Disney+                                |
| 22                   | Max                                                       |                                        |
| 25                   | Lemonade                                                  |                                        |
| 26                   |                                                           | Prime Video                            |
| 27                   | YouTube Premium                                           |                                        |
| One day from 5 to 10 | Austin Energy, Austin Water, Texas Gas Service            | Air-e, Triple A, Gases del Caribe      |
| Last                 | Interest paid, and in some months the Monthly service fee | Rendimientos                           |

- **Transfers have two rows,** one leaving an account and one arriving in the other.
- **The card payment** is the previous month's card purchases and fees, less its refunds. The card is
  always paid in full, so nobody is charged interest.
- **Netflix goes up every 1 February,** by USD 1 in `us` and COP 2,000 in `co`.

### Everyday purchases

- **How many:** each category has an average number of purchases a day. Restaurants rise from
  Friday to Sunday, bars on Friday and Saturday. Coffee falls at the weekend. Shopping rises in
  November and December.
- **Where:** half go to the long tail where there is one. Among the named merchants, the first in the
  catalog's list are the favourites and are picked far more often.
- **How much:** amounts spread around the merchant's typical one, scaled down so that each person spends
  about what they earn.
- **Extra income:** a freelance payment now and then, on a weekday.

### Once a year

- **June:** a trip of five to seven days, to San Diego or San Andrés. The flights are bought three to
  eight weeks before, and the lodging is paid on the first day. Spending at home drops while the person
  is away.
- **December:** gifts from the 1st to the 23rd, on top of the higher shopping rates.
- **March:** one large purchase of electronics.

### Corrections

- **Refunds:** about 2% of shopping purchases come back 3 to 20 days later, 70% of them in full.
- **Double charges:** about every 90 days an everyday purchase is charged twice. The second charge is
  refunded in full 2 to 5 days later.

## What is always true

Tests hold the generator to these. The first eight are checked on random days from seven years, and the
rest on one or two whole years or on sample windows of 548 days.

| Guarantee                                                                                                   | Test in `src/data/generator/generate.test.ts`                                         |
| ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| The same day always has the same rows, computed first, again or as part of any range                        | `is deterministic: the same day, whether computed cold, warm or inside any range`     |
| Ids are `txn_<dataset>_<yyyymmdd>_<nn>`, numbered from 01 with no gaps                                      | `keeps every invariant on any day`                                                    |
| Every account, category and merchant exists in the catalog                                                  | `keeps every invariant on any day`                                                    |
| Purchases and fees are negative. Refunds, income and interest are positive. No amount is zero               | `keeps every invariant on any day`                                                    |
| Amounts are whole cents in `us` and whole hundreds of pesos in `co`                                         | `keeps every invariant on any day`                                                    |
| The transfers of a day add up to zero                                                                       | `keeps every invariant on any day`                                                    |
| A refund points to a purchase 2 to 20 days earlier, with the same account and merchant, and is never larger | `keeps every invariant on any day`                                                    |
| A day has at most 30 rows                                                                                   | `keeps every invariant on any day`                                                    |
| The card payment equals the previous month's card activity                                                  | `pays the card on the 20th from checking, exactly the previous month's card activity` |
| Pay falls on its days, and so do rent, utilities, bills and streaming, each with a test of its own          | `pays on paydays only, the net salary into checking`                                  |
| A window of 548 days holds 2,500 to 3,200 rows                                                              | `has 2,500–3,200 transactions, each day within bounds`                                |
| Spending is between 85% and 105% of income                                                                  | `spends close to what it earns`                                                       |
| Bank descriptors are plain ASCII, which text search relies on                                               | `are printable ASCII on every kind of row, which text search relies on`               |

## Which days are stored

Postgres keeps 548 days, ending yesterday in each person's time zone. At midnight the window moves: a day
is added and the oldest is dropped. `ensureDays` does both in one transaction, under a lock, so two
callers can't write the same day twice. It runs:

- in every Vercel build;
- from the daily cron, at 06:00 UTC;
- from `/api/query`, at most every 10 minutes on each server, and at once after midnight.

`materialized_days` records each stored day and the version of the generator that wrote it.

## How to

Start a local database first, with Docker running:

```sh
pnpm db:up && pnpm db:migrate && pnpm db:seed && pnpm db:materialize
```

### Look at a day

This needs no database:

```sh
node --input-type=module -e "
  import { generateDay } from './src/data/generator/generate.ts';
  console.table(generateDay('us', '2026-12-01'));
"
```

### Write a day again

Use this when someone has edited or deleted rows of a day in a local database. Remove the day from
`materialized_days`, and the next run replaces all its rows:

```sh
docker compose exec postgres psql -U lupa -d lupa \
  -c "delete from materialized_days where dataset_id = 'us' and day = '2026-12-01'"
pnpm db:materialize
```

The rows come back exactly as they were, ids included. Only days inside the window can be written.

Both commands must reach the same database. If `.env.local` sets `DATABASE_URL`, the second one uses that
instead of Docker's, so run the `delete` there.

### Change what the generator writes

1. Edit the profile, the catalog or the generator.
2. Run `pnpm test:unit`. The test `matches a fingerprint of the output` fails whenever January to March
   2026 changed. A change that only shows in other months, such as the June trip, doesn't trip it.
3. Add 1 to `GENERATOR_VERSION` in `generate.ts`, and put the new version and fingerprint in the test.

The version matters because refunds and card payments look back at earlier days. If old and new days were
mixed, a refund could point to a purchase that no longer exists. When `ensureDays` finds an older version,
it writes the whole window again, on every database the next build or query reaches.

The eval cases and the recorded examples are answers about this data, so they change with it.
