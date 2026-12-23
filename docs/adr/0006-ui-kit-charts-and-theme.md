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

### As built (M2.4): the charts

- **Packages:** d3-array 3.2.5, d3-scale 4.0.3 and d3-shape 3.2.1, with their types. Only the trend uses
  them, for its scale and its line, and its file loads on demand.
- **Positions are percentages, and nothing is measured.** A chart fits any width, also in the server's
  HTML, and nothing moves once the scripts run. The SVG holds only what can stretch: the line, its wash
  and the average. Bars, columns, dots and text are HTML.
- **The first view's chart is in the first load,** the bars, so it is there without JavaScript. The other
  charts, the list and the tables load on demand, inside `LoadBoundary`, which keeps a slow or missing
  file from taking the page with it. They use `React.lazy`: without a fallback, `next/dynamic` has no
  boundary of its own, and its code is 1.4 KB. The page is at 168.9 of 170 KB.
- **The value of the last day and the average are written above the plot,** beside a dot and a dashed
  line, and not on it, as plan 7.12 has them. On the plot they covered other marks.
- **Tooltips open below their mark,** where there are no controls to cover. They stay while the pointer is
  on them (WCAG 1.4.13), and close with Escape or a touch elsewhere.
- **A long trend keeps three marks in the page for screen readers,** the current one and its neighbours,
  since a year and a half has 548 days. The arrow keys bring the rest, and the table has them all.
- **A change shows its direction in words and an arrow.** Only the arrow has the colour: the red of the
  palette doesn't reach 4.5 to 1 as text. A percentage that can't be worked out, or rounds to zero, gives
  way to the amount.
- **An ungrouped comparison leaves out the tile with the number it already shows.**

### As built (M2.5): status, series and forced colours

- **The tokens now have the palette's status colours and two more series,** for the /stats page. The
  validator's output is in [palette-check.md](../design/palette-check.md), and a test fails when the
  colours in use are no longer the ones it checked. The script itself stays in the skill.
- **Some of them are under 3:1 on light, by the palette's design:** orange, aqua, warning, serious, and good
  on the page. They always come with words. The contrast test names them and allows no others.
- **Forced colours are a third set of tokens.** In a contrast theme each token becomes one of the visitor's
  own colours, so a mark needs no rule of its own. Where only a colour told things apart, a shape does it
  now: "Other" is a hollow bar, and the closed tabs lose their line.
- **The average line has a gap around it where it crosses a column,** in every theme. Its gray on the blue columns had a contrast of
  about 1.4 to 1, and in forced colours the two are the same colour.

### As built (M5.1): the charts of /stats

- **One frame for every chart over time,** `src/components/charts/plot.tsx`: axes, grid, marks, keyboard, pointer and
  tooltip. The explorer's trend uses it too, and its screenshots didn't change by a pixel.
- **The last values of the two latency lines are in the legend above the plot,** for the reason M2.4 gives: at the
  ends of the lines they would cover each other.
- **A day with new answers between two without is a dot.** A line needs two days, and wouldn't show it.

### As built (M5.5): what the accessibility audit changed

- **A chart over time has all its marks in the page, up to 100.** M2.4 kept three of any trend, which made sense
  for 548 days and hid the rest of a 12-month chart from anyone who reads the page without its arrow keys. Past
  100, the chart's name says that only the days nearby are there, and that the table has them all.
- **What only the tooltip said is in the marks' names too:** "not the whole period" and "today, so far". The
  average is text that can be read.
- **The scrolling box around a table is a group,** not a region: one landmark for each table was too many.
- **Announcements are new elements,** since a live region whose text stays the same says nothing. The regions are
  there from the start and are never hidden, for the same reason.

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
