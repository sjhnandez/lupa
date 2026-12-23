# Accessibility

The target is WCAG 2.2 at level AA (plan 10.2). The statement for visitors, with the known limitations,
is the app's `/accessibility` page. Its text is in `messages/`, and this page records what stands
behind it.

## What runs on every pull request

| Check                                                                                                                        | Where                                                            |
| ---------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| axe finds no violations on any page, in both languages and both themes, in five browsers                                     | `e2e/skeleton.spec.ts`                                           |
| axe finds no violations in any component's stories, each in both themes                                                      | Storybook (`pnpm test:storybook`)                                |
| Every component's file is used by a story, and every file of stories has one in Spanish                                      | `test/stories.test.ts`                                           |
| Every filter's panel passes axe, in both languages and both themes                                                           | `e2e/filters.spec.ts`                                            |
| A whole visit works with the keyboard alone, and the focus can be seen at every stop                                         | `e2e/journeys.spec.ts`                                           |
| The skip link comes first, the explorer has one to its results, Back works after both, and the header can be walked with Tab | `e2e/skeleton.spec.ts`                                           |
| Every page has a title of its own, the "not found" page included                                                             | `e2e/skeleton.spec.ts`                                           |
| A button that goes away with its own press hands the focus on                                                                | `controls.test.tsx`, `ask.test.tsx`                              |
| A new answer is announced, also when it reads like the last one, and in the phone's sheet of filters                         | `explorer-view.test.tsx`, `ask.test.tsx`, `controls.test.tsx`    |
| The focus comes back from the bot check's box when it goes away                                                              | `src/components/ask/turnstile.test.tsx`                          |
| It is announced when Lupa is asking or writing, and when the bot check waits for a click                                     | `src/components/ask/ask.test.tsx`                                |
| A wrong amount is told apart by its field, which takes the focus                                                             | `src/components/explorer/controls.test.tsx`                      |
| What is seen in the header follows the tab order, from 320 to 1,280 pixels                                                   | `e2e/shell.spec.ts`                                              |
| No page scrolls sideways at 320 pixels, the same as 400% zoom at 1,280                                                       | `e2e/shell.spec.ts`                                              |
| Text keeps its place with the spacing of WCAG 1.4.12, on every page, at 320, 640 and 1,280 pixels                            | `e2e/shell.spec.ts`                                              |
| Every view passes axe at its own size and at 320 pixels, as a chart and as a table                                           | `e2e/views.spec.ts`                                              |
| The arrow keys read every chart, and its tooltip stays under the pointer and closes with Escape                              | `e2e/views.spec.ts`, `src/components/charts/charts.test.tsx`     |
| Arrows, Home, End and Space held with Alt, Ctrl, Meta or Shift are left to the browser                                       | `keyAction` (`src/components/keys.ts`), lint `lupa/plain-keys`   |
| Ctrl K or ⌘K reaches the ask box, the focus stays there after Ask, and a choice takes the focus                              | `src/components/ask/ask.test.tsx`, `e2e/ask.spec.ts`             |
| Refusals and failures come in an alert; the explanation is read once it is finished and checked                              | `src/components/ask/ask.test.tsx`                                |
| Escape stops an explanation; the controls the AI set say so in their description                                             | `src/components/ask/ask.test.tsx`                                |
| Every state of the ask interface in plan 4.6 has a story, in English and Spanish, that passes axe in both themes             | `src/components/ask/ask.stories.tsx`                             |
| Asking, choosing among options and stopping an explanation work with the keyboard alone, in five browsers                    | `e2e/ask.spec.ts`                                                |
| The bars of /evals work with the keyboard, and the page passes axe with its charts as tables too                             | `e2e/evals.spec.ts`                                              |
| The charts of /stats work with the keyboard and by touch, and the page passes axe with its charts as tables too              | `e2e/stats.spec.ts`                                              |
| In forced colours, what is told apart by colour also differs in shape                                                        | `e2e/forced-colors.spec.ts`                                      |
| The colours of the charts pass the palette's validator                                                                       | `test/docs.test.ts`, [palette-check.md](design/palette-check.md) |
| Text has a contrast of at least 4.5 to 1, and controls at least 3 to 1                                                       | `src/styles/tokens.test.ts`                                      |
| Lighthouse gives accessibility 100                                                                                           | `pnpm lighthouse`                                                |

## What was checked by hand

| Date       | Check                                                                                                          | Result                                                                                                                                                                             |
| ---------- | -------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2026-12-16 | Text spacing of WCAG 1.4.12 on the explorer, About and Accessibility, at five widths, in both languages        | Nothing overflows or is cut off                                                                                                                                                    |
| 2026-12-22 | An audit of the code against WCAG 2.2 AA by the a11y-reviewer agent, an AI, with its doubts tried out in jsdom | 19 findings, no blockers. All are fixed ([AI log](ai-log.md)), but charts of over 100 days still show a screen reader only the days next to the current one, as the statement says |
| 2026-12-23 | The bot check with Cloudflare's real widget, in Chromium, Firefox and WebKit                                   | It is announced, and the focus comes back                                                                                                                                          |

## Known exception

While an answer loads, the one before stays in place at 60% opacity (plan 7.11), and its secondary text is
then at about 2.5 to 1. It keeps the place and shows that the numbers are about to change. The region is
also marked as busy, and it lasts as long as the request, with an error if it fails. The story that shows it
is the only one without axe's contrast rule.

## Not done yet

- **Screen readers:** nobody has listened to Lupa with one yet. [The script](qa/screen-readers.md) has the steps for
  NVDA with Firefox and VoiceOver on iOS, and the log of each pass.

When something here changes, change the statement too, and the review date in
`src/components/content/accessibility-content.tsx`.
