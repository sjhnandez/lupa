# The screen-reader pass

A script for hearing Lupa the way a blind visitor does, with NVDA and Firefox on a PC and VoiceOver on an
iPhone. It takes about 30 minutes, and no experience with screen readers. axe and the browser tests cover
what a machine can check. This is for what only an ear can: whether the right thing is said, once, at the
right time.

The words in quotes are Lupa's, taken from the running app on 2026-12-23. The screen reader adds its own,
such as "link", "heading level 2" or "list with 6 items", in its own order. Those can differ.

**A step fails** if its words aren't said, are said twice or too late to matter, are cut off by something
else, or leave you unsure of where you are. Write down what you heard. "I got lost here" is a finding too.

Short of time? The steps most likely to fail are P8, P12, V1, V7, V9, B1 and B2.

## Before you start

1. On the computer with the repository:

   ```sh
   pnpm build
   AI_IMPL=fake AI_ENABLED=true AI_FAKE_WORD_MS=200 node scripts/with-test-db.ts pnpm start
   ```

   It needs Docker. The AI is the scripted stand-in, and the data is always as of November 18, 2026, so the
   amounts below come out the same every time. Ctrl C stops it, and its database goes with it.

2. The PC and the phone reach it at `http://<that computer's address>:3100`, on the same network.
   `hostname -I` gives the address. If they can't, its firewall may be closed to that port.

3. One address may ask 10 new questions an hour. The script uses six. To do parts of it again, stop the app
   and start it again.

## On a PC: NVDA with Firefox

[NVDA](https://www.nvaccess.org/download/) is free. The key it calls NVDA is Insert. What you need:

| Key                 | What it does                                                                  |
| ------------------- | ----------------------------------------------------------------------------- |
| Ctrl                | Stops the speech                                                              |
| ↓ and ↑             | Read the next or the previous line                                            |
| H, D, T             | Go to the next heading, landmark or table                                     |
| Ctrl + Alt + arrows | Move between the cells of a table                                             |
| NVDA + Space        | Switches between reading (the arrows are NVDA's) and using a control (Lupa's) |
| NVDA + T            | Says the page's title                                                         |
| NVDA + Q            | Closes NVDA                                                                   |

In NVDA's menu, Tools, Speech viewer shows what it says as text, to copy into the log.

Open `/en`.

| Step | Do                                                                                            | You should hear                                                                                                                                                              |
| ---- | --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1   | NVDA + T. Then Tab, once                                                                      | "Lupa · Ask about your spending", then "Skip to main content"                                                                                                                |
| P2   | H, several times                                                                              | "Explore your spending" at level 1, "Spending by category this month." at 2, "Breakdown by category" at 3                                                                    |
| P3   | Ctrl + K, type "Spending on groceries this month", Enter                                      | "Ask about your spending" for the box. Then "Asking…", and "Updated. Total spending on Groceries this month. Money out: $254.85. Transactions: 7"                            |
| P4   | Enter again, in the same box                                                                  | The same "Updated…" once more: the same answer is still news                                                                                                                 |
| P5   | Ctrl + K, type "#clarify Uber", Enter                                                         | "Which merchant did you mean?"                                                                                                                                               |
| P6   | Tab, then Enter                                                                               | "Total spending at Uber across all dates.", then "Updated. Total spending at Uber across all dates. Money out: $2,043.39…"                                                   |
| P7   | Ctrl + K, type "#busy now", Enter                                                             | "The AI is busy right now. Try again in a moment."                                                                                                                           |
| P8   | Go to the button Explain and press Enter. Listen until it ends                                | "Writing…", some seconds of silence, then the whole text in one go: "Total spending at Uber across all dates: $2,043.39. …"                                                  |
| P9   | Enter on the same button, now called "Try again", and Escape while it writes                  | "Writing…", then "Stopped."                                                                                                                                                  |
| P10  | Open `/en` again. Go to the button "Category All", Enter. Type "cof", ↓ until "Coffee", Enter | "Search categories", how many options are left as you type, each option as you reach it, then "Updated…". Escape closes the list and says the button, now "Category Coffee"  |
| P11  | Go to the button "Amount Any", Enter. Type 50 in "At least" and 10 in "At most", Enter        | "The first amount has to be the smaller one."                                                                                                                                |
| P12  | Open `/en` again. Tab to the first bar of the chart, then ↓ twice                             | "Housing: $1,957.79, 6 transactions.", then "Food and drink: $923.50, 47 transactions." and "Shopping: $308.09, 12 transactions.", whether NVDA is reading or using controls |
| P13  | Go to the button "Show as table", Enter. T, then Ctrl + Alt + ↓ and → through some cells      | That the button is pressed. In the table, the column's name when you change column, and the row's when you change row                                                        |
| P14  | Go to the tab Transactions, Enter. T, then Ctrl + Alt + ↓ and →                               | "Updated. Expenses this month, newest first. … 1–50, page 1 of 2". In the table, the merchant is the name of the row                                                         |
| P15  | Go to the button Next, below the table, Enter                                                 | "Updated. … 51–85, page 2 of 2", and you are at the top of the table                                                                                                         |
| P16  | Open `/en/stats`. H to "AI budget for November 2026", then ↓. Go to the chart below and use ↓ | "$1.27 of $5.00". In the chart, the day, how many answers, and how many of each kind: "Nov 5: 58 answers. New: 18. Stored: 7. Recorded: 33."                                 |
| P17  | Open `/en/nothing-here`                                                                       | "Page not found · Lupa"                                                                                                                                                      |

## On an iPhone: VoiceOver, in Spanish

In Settings, Accessibility, Accessibility Shortcut, choose VoiceOver. Then three clicks of the side button
turn it on and off. What you need:

| Gesture                       | What it does                                                          |
| ----------------------------- | --------------------------------------------------------------------- |
| Swipe right or left           | Goes to the next or the previous thing                                |
| Double tap                    | Presses it                                                            |
| Turn two fingers, like a dial | Chooses what swiping up and down goes through: headings, tables, rows |
| Two fingers in a quick Z      | Goes back or closes, like Escape                                      |
| Tap with two fingers          | Stops and resumes the speech                                          |

Open `/es?ds=co` in Safari. The page says it is in Spanish, so VoiceOver should change voice by itself.

| Step | Do                                                                        | You should hear                                                                                                                                                |
| ---- | ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| V1   | Swipe right through the header                                            | "EN · English" in an English voice, "ES · Español", the theme, the two sets of data and which one is chosen, and the pages. Nothing without a name             |
| V2   | Choose headings with two fingers, and swipe down                          | "Explora tus gastos", "Gastos por categoría este mes.", "Desglose por categoría"                                                                               |
| V3   | Go to the box "Pregunta por tus gastos", type "#clarify Didi" and send it | "Preguntando…", then "¿A qué comercio te refieres?"                                                                                                            |
| V4   | Swipe right to the first choice, double tap                               | "Actualizado. Total de gastos en DiDi en todas las fechas. Dinero que salió: $ 447.500. Movimientos: 79"                                                       |
| V5   | Type "#busy ahora" and send it                                            | "La IA está ocupada en este momento. Intenta de nuevo en un momento."                                                                                          |
| V6   | Open `/es?ds=co` again. Double tap "Filtros (2)"                          | That a dialog called "Filtros" opened. Swiping to the end stays inside it, and never reaches the page behind                                                   |
| V7   | "Período Este mes", then "Este año"                                       | Without leaving the dialog: "Actualizado. Gastos por categoría este año. Dinero que salió: $ 68.731.600. Movimientos: 1.556"                                   |
| V8   | "Ver resultados"                                                          | You are back on "Filtros (2)"                                                                                                                                  |
| V9   | The tab "Tendencia". Swipe right through the chart                        | "Actualizado. Gastos por mes este año. …", then each month with its amount. The last one says "no es el período completo"                                      |
| V10  | Set "Cada" to "Día". Swipe to the chart                                   | "Actualizado. Gastos por día este año. …". The chart says that only the days next to the current one can be read there, and that "Ver como tabla" has them all |
| V11  | "Explicar"                                                                | "Escribiendo…", then the whole text in one go                                                                                                                  |
| V12  | The tab "Movimientos". Swipe right through the first two rows             | The date, the merchant, the amount, and a button for the details with the merchant and the date in its name                                                    |

## The bot check

Nearly all visitors never see it, since Cloudflare only asks when in doubt. To make it ask always, build with
Cloudflare's test key for that, and start the app as before:

```sh
NEXT_PUBLIC_TURNSTILE_SITE_KEY=3x00000000000000000000FF pnpm build
```

| Step | Do                                             | You should hear                                                                                                                                    |
| ---- | ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| B1   | On either device, ask "#off hello"             | "Cloudflare needs you to confirm that you're not a bot. Complete its check below, and your answer will follow." In Spanish, "Cloudflare necesita…" |
| B2   | Go on from there to its checkbox, and press it | "I can only answer questions about the transactions in this demo." You are back in the box for the question                                        |

Run `pnpm build` once more afterwards, so that no other test runs on this build.

## Log

One row for each pass and device. Each step that fails gets an issue with the label `area/a11y`, and its number
goes here.

| Date | Version | With | Failed steps, and what was heard | Issues |
| ---- | ------- | ---- | -------------------------------- | ------ |

No pass yet. After the first one, change "Nobody has tested Lupa with a screen reader yet" on the
accessibility page (`Accessibility.limitations.screenReader`, in both languages) and "Not done yet" in
[accessibility.md](../accessibility.md).
