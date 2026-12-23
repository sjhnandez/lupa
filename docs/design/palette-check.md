# Palette check

The colours of the charts are steps of the dataviz skill's reference palette. Its script,
`validate_palette.js`, checks what can be computed: lightness, chroma, contrast with the card, and how far
apart the colours are for people with and without a colour vision deficiency. The colours live in
[`src/styles/tokens.css`](../../src/styles/tokens.css). `test/docs.test.ts` fails when they are no longer the
ones checked here.

Last run on 2026-12-22, with Claude Code's dataviz skill 2.1.355. The output was the same as on 2026-12-16, with
2.1.347.

| Colours                                | Tokens, in order                       | Light                    | Dark   |
| -------------------------------------- | -------------------------------------- | ------------------------ | ------ |
| Three series, for the /stats page (M5) | `--accent`, `--series-2`, `--series-3` | Passes, with one warning | Passes |
| Before and now, in a comparison        | `--chart-previous`, `--chart-current`  | Passes                   | Passes |

**The warning:** on a light card, orange and aqua have a contrast under 3 to 1. A chart that uses them
names its series beside the marks, or has a table. Every chart of Lupa has both.

**On /stats,** the three series are the kinds of answer: new, stored and recorded. A day may lack one, so any two
can touch: the script passes with `--pairs all` too, in both modes. The two lines of the latency chart are the pair
of a comparison: two steps of the blue that stands for new answers.

## What the script doesn't check

- **Status colours** (`--status-good`, `--status-warning`, `--status-serious`, `--status-critical`) always come
  with an icon and words. On light, warning and serious are under 3 to 1 on purpose, and good is just under it
  on the page. `src/styles/tokens.test.ts` lists these exceptions and allows no others.
- **The bars of the /evals page** are the accent on a track, which is the accent at 15% on the card. The bar has
  a contrast with its track of 3.4 to 1 on light and 4.2 to 1 on dark. Each bar has its value beside it.
- **Forced colours,** such as Windows contrast themes, replace every colour with a few of the visitor's own.
  Shapes then do the work: a ring and a dot for the two periods, a hollow bar for "Other", a gap around the
  average line, a line under the open tab, and an edge on the tracks of /evals. On /stats, the kinds of answer are
  full, hollow and striped, and the upper line is dashed. `e2e/forced-colors.spec.ts` checks them in Chromium and
  Firefox. WebKit has no forced colours.

## Output

### Three series for /stats, light

```text
$ node validate_palette.js "#257de0,#f47230,#00b894" --mode light
Palette (light, surface #ffffff, categorical): 3 slots
  [PASS] Lightness band         all 3 inside L 0.43–0.78
  [PASS] Chroma floor           all 3 >= 0.1
  [PASS] CVD separation         worst adjacent #00b894↔#f47230 ΔE 12.6 (deutan) · tritan 31.8
  [PASS] Normal-vision floor    worst adjacent #00b894↔#f47230 ΔE 28.1 (normal)
  [WARN] Contrast vs surface    below 3:1 — relief required (visible labels or table view): [["#f47230",2.88],["#00b894",2.54]]

  → NO CHECK FAILS, but act on each WARN  (CVD in the 6–8 floor band is legal ONLY with secondary encoding: direct labels, gaps, or texture)
  scope: categorical palettes only. For a lone status/text color check text contrast with this script's apca() or contrast(); for a sequential ramp, lightness monotonicity.
```

### Three series for /stats, dark

```text
$ node validate_palette.js "#338ced,#e76624,#00a888" --mode dark
Palette (dark, surface #191919, categorical): 3 slots
  [PASS] Lightness band         all 3 inside L 0.48–0.7
  [PASS] Chroma floor           all 3 >= 0.1
  [PASS] CVD separation         worst adjacent #00a888↔#e76624 ΔE 12.8 (deutan) · tritan 32.9
  [PASS] Normal-vision floor    worst adjacent #00a888↔#e76624 ΔE 27.4 (normal)
  [PASS] Contrast vs surface    all 3 >= 3:1

  → ALL CHECKS PASS  (CVD in the 6–8 floor band is legal ONLY with secondary encoding: direct labels, gaps, or texture)
  scope: categorical palettes only. For a lone status/text color check text contrast with this script's apca() or contrast(); for a sequential ramp, lightness monotonicity.
```

### The two periods of a comparison, light

```text
$ node validate_palette.js "#338ced,#0f4a96" --ordinal --mode light
Palette (light, surface #ffffff, ordinal ramp): 2 slots
  [PASS] Lightness monotone     steps read light→dark
  [PASS] Adjacent ΔL            all gaps >= 0.06
  [PASS] Light-end contrast     #338ced at 3.43:1 vs surface
  [PASS] Single hue             hue spread 4°

  → ALL CHECKS PASS  (ordinal: one hue, monotone L, visible step gaps, light end clears surface)
```

### The two periods of a comparison, dark

```text
$ node validate_palette.js "#257de0,#b6d5f8" --ordinal --mode dark
Palette (dark, surface #191919, ordinal ramp): 2 slots
  [PASS] Lightness monotone     steps read dark→light
  [PASS] Adjacent ΔL            all gaps >= 0.06
  [PASS] Light-end contrast     #257de0 at 4.26:1 vs surface
  [PASS] Single hue             hue spread 3°

  → ALL CHECKS PASS  (ordinal: one hue, monotone L, visible step gaps, light end clears surface)
```
