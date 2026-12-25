# Glossary

The words Lupa uses in English and in Spanish, so that one thing has one name on every page (plan 4.8). The
strings are in [`messages/`](../messages/es.json), and the sentence that describes a view is written by
[`src/core/describe.ts`](../src/core/describe.ts). Both follow this page.

`test/docs.test.ts` looks each term up in the string beside it, so a term can't change in one place only.

## Tone

- **Plain and short,** in both languages. Say what happened and what to do next.
- **Speak to the reader:** "you" and "tú", never "usted". The forms are the ones used in Colombia and also
  understood elsewhere: "escribe", not "escribí" or "escribid".
- **The interface says "I" only when it declines** ("I can't help with that"). Everywhere else it is Lupa, or nobody.
- **Spanish is written, not translated.** If the English has a turn of phrase, look for what a person would say.
- **Capitals:** only the first word of a title, in both languages.

## Terms

| English           | Spanish               | String                      | Notes                                                                              |
| ----------------- | --------------------- | --------------------------- | ---------------------------------------------------------------------------------- |
| spending          | gastos                | `Explorer.title`            | Never "consumo". One of them is "un gasto"                                         |
| transactions      | movimientos           | `Explorer.view.list`        | What banks in Colombia call them. Not "transacciones"                              |
| merchant          | comercio              | `Explorer.filters.merchant` | Also for a person or an app. Not "comerciante" or "tienda"                         |
| category          | categoría             | `Explorer.filters.category` | One inside another is "subcategoría"                                               |
| account           | cuenta                | `Explorer.filters.account`  | Credit cards too                                                                   |
| amount            | monto                 | `Explorer.filters.amount`   | Not "importe" or "cantidad"                                                        |
| money out         | dinero que salió      | `Explorer.summary.out`      | In the filter, where there is less room, "Salidas"                                 |
| money in          | dinero que entró      | `Explorer.summary.in`       | In the filter, "Entradas"                                                          |
| period            | periodo               | `Explorer.period.label`     | Without the accent, everywhere. Both are correct, and mixing them looks careless   |
| view              | vista                 | `Explorer.view.label`       | One of the five kinds                                                              |
| breakdown         | desglose              | `Explorer.view.breakdown`   |                                                                                    |
| trend             | tendencia             | `Explorer.view.trend`       |                                                                                    |
| compare           | comparación           | `Explorer.view.compare`     | The tabs are nouns in Spanish                                                      |
| filters           | filtros               | `Explorer.filters.title`    | They are taken off: "Quitar filtros"                                               |
| table             | tabla                 | `Charts.asTable`            | A chart is "un gráfico", not "una gráfica"                                         |
| the AI            | la IA                 | `Ask.failure.ai_disabled`   | Never the model's name, except in "How this was answered"                          |
| stand-in          | sustituto programado  | `Ask.demo`                  | The scripted one that answers in demo mode                                         |
| recorded answer   | respuesta grabada     | `Ask.how.recorded`          | From an example. "Guardada" is another thing: an answer stored since earlier today |
| explanation       | explicación           | `Ask.explain.title`         |                                                                                    |
| evals             | evaluaciones          | `Header.nav.evals`          | In the menu. Elsewhere, say what they do: "how well the AI works"                  |
| budget            | presupuesto           | `Stats.budget.title`        |                                                                                    |
| bank transactions | movimientos bancarios | `Metadata.description`      | The data is "sintético", and in running text "inventado"                           |

## Left as they are

Lupa, Claude Code, DeepSeek, SQL, tokens, commit, Safari and the names of merchants, which are the same in both languages.
Amounts, dates and percentages are never typed: `Intl` writes them for the language and the dataset's country.
