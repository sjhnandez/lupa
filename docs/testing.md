# Testing

What is tested, where, and how to add to it. [ADR 0009](adr/0009-testing-ci-and-supply-chain.md) has the reasons. The
AI module is measured apart, by [the evals](evals.md).

`pnpm check` runs everything below but the weekly mutation tests, in the order CI does, and stops at the first
failure. `pnpm check:fast` runs the static checks and the tests that need no browser and no Docker, in about a minute.

## The layers

| Layer         | Command                 | CI job        | What it would catch                                                                                           |
| ------------- | ----------------------- | ------------- | ------------------------------------------------------------------------------------------------------------- |
| Static checks | `pnpm typecheck`        | `static`      | Types, with `pnpm lint`, `pnpm format:check` and `pnpm i18n:check` beside it                                  |
| Unit          | `pnpm test:unit`        | `unit`        | A wrong date, sentence, number or query, and a document that no longer matches the code                       |
| Component     | `pnpm test:component`   | `unit`        | A control that doesn't do what it says, in jsdom                                                              |
| Stories       | `pnpm test:storybook`   | `unit`        | A state of a component that breaks or fails axe, in Chromium, in both themes                                  |
| Contract      | `pnpm test:contract`    | `unit`        | An AI module that breaks the rules it agreed to. In CI, the stand-in's                                        |
| Evals         | `pnpm eval`             | `unit`        | A grader or a case that is wrong, since the stand-in knows every answer                                       |
| Integration   | `pnpm test:integration` | `integration` | SQL, migrations, roles, limits and the budget, on a real Postgres 17 in Docker                                |
| Build         | `pnpm build`            | `build`       | A build that fails or, with `pnpm bundle:check`, one that sends the browser too much                          |
| End to end    | `pnpm test:e2e`         | `e2e`         | A visit that doesn't work, in three browsers and on two phones, with axe on every page                        |
| … in WebKit   | `pnpm test:e2e:webkit`  | `e2e`         | The same in Safari's engine, in Playwright's Docker image, for a machine that lacks WebKit's system libraries |
| Screenshots   | `pnpm test:visual`      | `visual`      | Any pixel that changed without anyone meaning it to                                                           |
| Speed         | `pnpm lighthouse`       | `lighthouse`  | A page that is slow, moves about or scores below its budget                                                   |
| Security      | `pnpm security`         | `security`    | A secret in the history, a dependency with a known hole                                                       |
| Authorship    | `pnpm authorship`       | `authorship`  | A commit of Claude's that touches the maintainer's module                                                     |

[Mutation testing](mutation-testing.md) runs every week and asks whether these tests would notice a mistake. The
[screen-reader script](qa/screen-readers.md) is for a person.

## What every test can count on

- **Nothing outside is called.** The AI is the scripted stand-in (`AI_IMPL=fake`), Cloudflare's script is replaced in the
  browser, and its test keys are answered without asking.
- **Today is 2026-11-18,** unless the test says otherwise. `LUPA_TODAY` sets it for the app, and the data is a pure
  function of the date, so amounts can be written down.
- **The database is its own.** Integration tests start a container each, and `scripts/with-test-db.ts` gives one to the
  browser tests, seeded and thrown away.
- **The stand-in can be told what to do.** A question that starts with `#busy`, `#timeout`, `#refused`, `#invalid`,
  `#clarify`, `#off` or `#slow` gets that ([`fake.ts`](../src/ai-contract/fake.ts)).

## The query engine is written twice

One implementation compiles a query to SQL, and another answers it in memory
([ADR 0005](adr/0005-query-engine-compiler-and-reference.md)). They share the definitions, such as which days a
query covers, and filter, add up and sort on their own. An integration test gives both the same random queries and
compares every row, so a mistake in that work has to be made twice, in the same way, to get through. The evals use the one in memory.

## Adding a test

1. **Put it in the lowest layer that can fail for the reason you have in mind.** Dates belong in a unit test, focus in
   a component or a browser.
2. **See it fail first.** A test for a bug has to fail on the old code, for that reason.
3. **Find things as a visitor would,** by role, label or text. Count key presses only when the count is the point.
4. **Give every component a story,** and every file of stories one in Spanish. `test/stories.test.ts` checks both.
5. **After a change that can be seen,** run `pnpm build` and `pnpm test:visual:update`, and look at each picture before
   committing it.

A test that fails now and then is a bug, in the test or in the app. Find the cause before touching the timeout.

## On a small machine

The browser tests take what they are given. If other things run beside them, give them less:
`pnpm test:e2e --workers=3`, `pnpm test:integration --maxWorkers=3`. A test that ran out of time on a busy machine says
nothing until it has failed on a quiet one.
