# ADR 0006: Tailwind and shadcn/ui, our own SVG charts, tokens for two themes

- **Status:** Accepted
- **Date:** 2026-12-13
- **Plan:** sections 3 (UI kit, Charts, Theme, Font), 7.12, 7.14, 10.2

## Context

The interface must reach WCAG 2.2 AA with zero axe violations, support light and dark themes,
keep first-load JavaScript under 170 KB gzipped, and render charts that are keyboard- and
screen-reader-accessible with a table view.

## Decision

- **Tailwind CSS 4** with **shadcn/ui** components on Radix primitives, themed from
  `src/styles/tokens.css`. Tokens switch with the theme on their own, so components never need
  a `dark:` variant.
- **Charts are our own SVG components** on d3-scale, d3-shape and d3-array (from M2), following
  the dataviz skill and its validated reference palette: one form per view (plan 7.12), each in a
  `<figure>` with a heading, a code-written caption and a "Show as table" toggle, one tab stop
  with arrow keys between marks.
- **Theme:** light and dark, following the system unless the visitor picks the other theme. The
  choice lives in `localStorage` and `<html data-theme>`, set before first paint by a tiny inline
  script; there is no cookie. Picking the theme the system already shows clears the choice. A
  unit test checks every text and surface pair (≥ 4.5:1) and every UI boundary (≥ 3:1), and that
  the two dark blocks in tokens.css stay identical.
- **Font:** Instrument Sans through `next/font/google`, self-hosted at build time, Latin subset.
- The accent blue is for marks, selection and focus, never body text: on the light surfaces it
  reaches about 4:1, enough for UI boundaries but not for text.

### As built (M2.3): native elements instead of shadcn/ui

- **The controls are our own, on native elements,** and not shadcn/ui on Radix. The page had 6.3 KB of
  its JavaScript budget left. Radix's popover, dialog and tabs with cmdk, which shadcn/ui's combobox
  uses, come to 37 KB; the tabs alone are 10. The intent of plan 3 was accessible primitives that are
  quick to theme, and the browser has most of them:
  - `<dialog>` for the phone's filter sheet: it keeps the focus inside, closes with Escape and gives
    the focus back;
  - `<select>` for single choices, and date inputs for ranges.
- **What the browser lacks follows the APG patterns:** the view tabs, where arrows move and Enter
  opens, and the category and merchant comboboxes, where the focus stays in the text field
  (`aria-activedescendant`). axe runs on every one, open and closed, in both themes.
- **The panels load when someone first reaches for a filter** (`use-panels.ts`), all in one file. An old
  tab may ask for a file that a new deployment removed. The panel then says so and offers to reload,
  which loses nothing, since the URL holds the view.
- **Every filter has a control or a name.** Those without a control, such as weekdays from a link, are
  shown as buttons that remove them, so nothing narrows the results unseen.

## Consequences

- Full control of chart marks and accessibility, in a small bundle; but every chart behaviour
  (tooltips, keyboard, forced colors) is ours to build and test.
- Storybook builds with Vite, so it uses `@tailwindcss/vite` while Next.js uses
  `@tailwindcss/turbopack`; both read the same CSS.

## Alternatives considered

- **A chart library (Recharts, Nivo, ECharts):** larger bundles and accessibility we can't fully
  control.
- **next-themes:** an extra dependency for about 40 lines of code, and it would set a cookie in
  some configurations.
