# ADR 0007: State in the URL, TanStack Query for results, next-intl for two languages

- **Status:** Accepted
- **Date:** 2026-12-13
- **Plan:** sections 3 (State, i18n), 4.4, 7.11, 7.13

## Context

A view must be shareable, the back button must work, refetching must not flash, and both
languages must always be in sync, with amounts and dates formatted for the dataset's region.

## Decision

- **URL state with nuqs** (from M2): `ds` (dataset), `s` (base64url spec) and `q` (the last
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

## Consequences

- Opening a shared link reproduces the view exactly and calls no AI.
- Switching language keeps the page and its query (the header switch carries the query along).
- A key used through a variable (`t(locale)`) must be declared with an `i18n-keys:` comment so
  the check can see it.

## Alternatives considered

- **React state or a store:** not shareable, breaks the back button.
- **A locale cookie for returning visitors:** violates the no-cookie rule; the URL already
  carries the choice.
