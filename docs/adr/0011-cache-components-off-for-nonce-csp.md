# ADR 0011: Cache Components stay off so the CSP can use nonces

- **Status:** Accepted
- **Date:** 2026-12-13
- **Plan:** sections 10.4 (Web security), 7.11 (Rendering), 0.1

## Context

Plan 10.4 asks for "a Content Security Policy with nonces from middleware". The Next.js 16.5
scaffold turns on `cacheComponents` and `partialPrefetching` by default. Cache Components
prerender a static shell for each route (Partial Prerendering), and the Next.js CSP guide in
`node_modules/next/dist/docs/app/guides/content-security-policy.md` says: "Partial Prerendering
(PPR) is incompatible with nonce-based CSP since static shell scripts won't have access to the
nonce", and "you must use dynamic rendering to add nonces".

The same docs say both options will be enabled everywhere, and removed, in the next major
version of Next.js.

## Decision

Set `cacheComponents: false` in `next.config.ts` (and leave `partialPrefetching` unset, as it
only applies with Cache Components). M5 adds the nonce CSP in `src/proxy.ts` and renders pages
dynamically, as the guide describes.

In M0 and M1, pages without request data still prerender at build time; the explorer is
rendered per request anyway (its first render reads the spec from the URL).

### As built (M2.1)

Every page under `[locale]` renders per request since M2.1, not M5: the layout calls `connection()`.
The header's links depend on the query, and a prerendered page doesn't have it
([ADR 0007](0007-url-state-and-i18n.md)).

### As built (M5.2)

- **`src/proxy.ts` writes the policy** (`src/server/security-headers.ts`) on the request, where Next.js finds the
  nonce for its scripts, and on the response. The layout gives it to the theme script, the only inline one of
  ours. The other headers don't change, so `next.config.ts` sends them with every response.
- **`style-src-attr 'unsafe-inline'`:** the server draws the charts' marks with style attributes, and a nonce
  can't be put on those. `<style>` elements stay blocked.
- **The matcher has two parts.** Next.js's own pattern leaves out every path with a dot, as files have, but
  `/en/x.y` is a "not found" page inside the layout. So everything under a language is matched as well.
- **Tried with the real Turnstile** on 2026-12-22, since the tests put a stand-in in its place: in Chromium, with
  Cloudflare's test keys, the script loaded, its frame opened, a token came, and nothing broke the policy. The
  same with the key that forces a click.
- What each choice protects from is in the [threat model](../threat-model.md).

## Consequences

- The CSP keeps the plan's strongest form: per-request nonces with `'strict-dynamic'`, allowing
  `challenges.cloudflare.com` for Turnstile only.
- Pages can't be cached at the CDN once nonces are on; the explorer's API responses keep their
  `s-maxage=60` (plan 7.7).
- **Revisit with Next.js 17,** where Cache Components can't be turned off. The likely path is
  hash-based CSP with Subresource Integrity (experimental in Next.js 16; Turbopack support since
  16.2), recorded in a new ADR at that upgrade.

## Alternatives considered

- **Keep Cache Components and use SRI hashes now:** experimental, and a different control from
  the one the plan asks for.
- **Keep Cache Components and drop the nonce (`'unsafe-inline'`):** defeats the purpose of the
  CSP.
