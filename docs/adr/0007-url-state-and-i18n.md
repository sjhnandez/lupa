# ADR 0007: State in the URL, TanStack Query for results, next-intl for two languages

- **Status:** Accepted
- **Date:** 2026-12-13
- **Plan:** sections 3 (State, i18n), 4.4, 7.11, 7.13

## Context

A view must be shareable, the back button must work, refetching must not flash, and both
languages must always be in sync, with amounts and dates formatted for the dataset's region.

## Decision

- **URL state with nuqs** (from M2; replaced in M2.3, see below): `ds` (dataset), `s` (base64url spec) and `q` (the last
  question, shown but never sent to the AI on load). Invalid values fall back to the default view.
- **TanStack Query** fetches results keyed by dataset and spec hash, with `placeholderData`
  keeping the previous result at 60% opacity while the next loads.
- **next-intl 4** with `/en` and `/es` prefixes on every page. Visiting `/` negotiates the
  locale from Accept-Language. The locale lives only in the URL: next-intl's locale cookie is
  off, because plan 10.4 allows no cookies apart from Turnstile's.
- Server code reads the locale from **`next/root-params`** (the `[locale]` root segment). next-intl
  4.17 deprecates `setRequestLocale` and `requestLocale` in its favour.
- All strings live in `messages/en.json` and `messages/es.json`; English types the keys, and
  `scripts/i18n-check.ts` fails on keys missing from either file, empty values, unknown keys and
  unused keys.
- Amounts and dates use `Intl` with the interface language plus the dataset's region (`en-US`,
  `es-US`, `es-CO`) and the dataset's time zone, passed explicitly.

### As built (M1.8): the read routes

- **`/api/query` takes two parameters more than plan 7.7's `ds` and `s`:** `locale`, the language
  of the names and labels in the result (default `en`), and `page`, a page of a list, from 0. Both
  are in the URL because the CDN caches by URL.
- **It answers `{ result, sql, upToDate }`:** the `QueryResult` of `src/core/result.ts`, with the
  stat tiles, and the text and parameters of the statement behind the view. `answerQuery`
  (`src/server/answer-query.ts`) does the work, so the explorer's first render (M2) and Explain
  (M3) run the same code.
- **If materializing the missing days fails or takes over 4 seconds,** as while another process
  rebuilds them, it logs why and answers from the days it has. `upToDate` is then false and the
  answer isn't cached, since the latest days may not be counted. Waiting longer, or twice for a
  connection, would overrun the route's 15 seconds, and Vercel would answer instead of us.
- **Errors are `{ error, details? }`** with a status: 400 `invalid_request` (a parameter) or
  `invalid_spec` (the spec), each with the first ten problems as `{ code, path, message }`; 504
  `query_timeout`; 500 `internal`. The last two say no more than that; the reason is in the log,
  without the statement and parameters that Drizzle puts in its messages.
- **Caching:** successes get `public, max-age=0, s-maxage=60`, and an hour for `/api/merchants`,
  whose data changes only with a deployment. Errors get `no-store`. The browser keeps nothing:
  TanStack Query does that (M2).
- **`/api/health`** is 503 only when the database doesn't answer. It reports the AI's configuration
  without changing the status, because the explorer works without the AI.
- **The date** comes from `appClock` (`src/server/clock.ts`), which `LUPA_TODAY` fixes for
  end-to-end tests. It is ignored on Vercel.

### As built (M2.1): the header's links

- **The dataset lives only in the URL,** as `ds`. With no `ds`, or one that doesn't exist, it is the
  language's default: Austin in English, Barranquilla in Spanish. The header's and footer's links to
  other pages carry a chosen `ds` along.
- **Language links always spell out `ds`.** The default depends on the language, so a plain link from
  `/en` to `/es` would also change the data. They keep the query and the question too.
- **Dataset links open the explorer,** whatever page they are on, since the other pages don't depend on
  the dataset. The other dataset starts from its default view. A query's merchants, accounts and amounts
  belong to one: "over $25" would become over 25 pesos.
- **Pages render per request** from now on ([ADR 0011](0011-cache-components-off-for-nonce-csp.md)), so the
  links are right in the HTML. On a prerendered page the browser replaced them once it knew the query,
  and a keyboard user already on one lost their place.
- **The header has one order at every width:** logo, language, theme, dataset, links. The plan lists the
  dataset before the language, but then the groups can't each take a row on a phone without moving them
  out of the tab order. An end-to-end test compares what is seen with the tab order at four widths.
- **The footer links to the accessibility statement,** which plan 4.5 leaves out. Nothing else led there.
- **`src/data/catalog/datasets.ts`** holds what the browser needs about the datasets, so the header
  doesn't load the catalog of merchants.

### As built (M2.2): the explorer's state

- **Packages:** nuqs 2.10.3 (removed in M2.3) and @tanstack/react-query 5.108.7. Measured on the production build, they add
  5.9 and 9.8 KB of gzipped JavaScript.
- **Zod stays on the server.** The spec's schema would add 31.6 KB, and the budget had 16 left. The
  parsers in `src/components/explorer/url-state.ts` are shared, but for `s` they only decode. The server
  checks it with `validateSpec` before the page renders (`src/server/explorer-url.ts`). `decodeSpec`
  moved to `validate.ts`, so `encode.ts` doesn't load Zod.
- **An invalid value redirects** to the same URL without it. The page then shows the default view, as
  plan 7.11 asks, and the URL says what is on screen. It also means the browser only decodes specs that
  passed the check or that the app's controls wrote. `/api/query` still checks every one.
- **The server answers first,** with `answerQuery`, the function behind `/api/query`. If it can't within
  3 seconds, the page opens anyway and the browser asks. The answer carries its time, so a tab left open
  overnight doesn't take it for a new one.
- **An answer on screen stays** when asking for it again fails. The error shows only when there is nothing
  to show for the query.
- **Query keys use the spec's encoding, not its hash.** Both are unique, since both start from canonical
  JSON, but the browser's hash is asynchronous.
- **Every change is a step in the history,** so Back returns to the view before. Changes less than a
  second apart count as one, because some browsers change a select at every arrow key.
- **The default view** is spending this month, by category. On the 1st this month has no data yet, so it
  is last month. The server works it out, since it depends on the dataset's date.
- **The answer carries its own sentence and control labels** (`interpretation`). Writing them needs the
  names of 1,330 merchants, which the browser doesn't have.
- **Messages are compiled at build time,** with next-intl's `precompile`. It removes the message parser
  from the page and saves 8.5 KB. The option is experimental: if an update breaks it, removing it from
  `next.config.ts` is enough. Tests and Storybook use the ordinary parser on the same files.
- **Browser tests have their own database.** `scripts/with-test-db.ts` starts a throwaway Postgres with
  the data as of 2026-11-18 for the end-to-end, visual and Lighthouse runs, locally and in CI.

### As built (M2.3): Next.js's own history instead of nuqs

- **nuqs is gone,** one task after it came. `useUrlState` does what the explorer used it for in 40
  lines, with `history.pushState`, which Next.js's router follows. That frees 5.9 KB for the filters.
- **It also removes a delay.** nuqs holds back writes to the URL, up to 320 ms in Safari. A link followed
  within that time lost the last change, which made an end-to-end test fail in WebKit.
- **Next.js updates its hooks in a transition,** a moment after the URL. `useOptimistic` stands in until
  then, so a control never shows its old value.
- **`src/core/spec-values.ts`** holds the spec's fixed values and limits, so that controls can use them
  without loading Zod. **`src/core/edit-spec.ts`** has every change a control can make. A property test
  checks that each turns a valid spec into a valid one.
- **The server sends the names the filters need** with the page: categories and accounts, in the reader's
  language. Merchants are searched for, and an answer brings the names of those it filters by.

### As built (M2.4): the page of a list

- **`page` joins `ds`, `s` and `q`,** so Back, a reload and a shared link keep the place in a long list.
  People count from 1, so the URL does too; `/api/query` counts from 0. It isn't part of the query,
  because the same question has it at any page.
- **Any change to the query goes back to the first page.** A page past the last one says so and offers the
  first. One that isn't a number is dropped from the URL like any invalid value.

### As built (M2.6): when there is nothing to show

- **"Widen the date range" goes to all dates at once,** and keeps the other filters. If there is still
  nothing, the dates aren't why, and the button clears the filters instead. It is gone when nothing is left
  to change. Each press is a step of its own in the history, so Back returns to what found nothing.
- **A comparison widens to the last 90 days against the 90 before,** if they include its own. All dates can't
  be compared with anything, and a year has too little data before it.
- **"Loading…" shows only when there is no answer to keep,** which is when the server couldn't give the first
  one. Otherwise the last answer stays in place, dimmed, also an empty one.
- **Screen readers hear what an answer is about, not only its totals.** Two answers in a row with the same
  totals, or both empty, would otherwise read the same, and then nothing is announced.
- **The focus moves to the results** when a button goes away with its answer, so the keyboard keeps its
  place.

### As built (M2.8): one set of language links

- **The links to a page's other language are only in its head** (`src/i18n/metadata.ts`). next-intl's proxy
  also sent them as a header, with the address of whatever host was asked and another default page. Search
  engines could take either.

## Consequences

- Opening a shared link reproduces the view exactly and calls no AI.
- Switching language keeps the page and its query (the header switch carries the query along).
- A key used through a variable (`t(locale)`) must be declared with an `i18n-keys:` comment so
  the check can see it.

## Alternatives considered

- **React state or a store:** not shareable, breaks the back button.
- **A locale cookie for returning visitors:** violates the no-cookie rule; the URL already
  carries the choice.
