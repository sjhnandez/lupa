# Architecture decision records

Each record states one decision, why it was made and what it costs. ADRs 0001–0010 record the
decisions in section 3 of [the plan](../plan.md); later ones record new decisions and any
departure from the plan (plan 0.1). New records start from [the template](template.md) (`/adr`
in Claude Code).

| ADR                                                      | Decision                                                                      |
| -------------------------------------------------------- | ----------------------------------------------------------------------------- |
| [0001](0001-framework-toolchain-and-hosting.md)          | Framework, toolchain, pinned versions and hosting limits                      |
| [0002](0002-ai-boundary-query-spec.md)                   | The model returns a QuerySpec; code does everything else                      |
| [0003](0003-synthetic-deterministic-data.md)             | Synthetic data from a pure generator, in a rolling window                     |
| [0004](0004-postgres-neon-drizzle.md)                    | Postgres on Neon with Drizzle, read through a SELECT-only role                |
| [0005](0005-query-engine-compiler-and-reference.md)      | A Zod QuerySpec, a SQL compiler and an in-memory reference engine             |
| [0006](0006-ui-kit-charts-and-theme.md)                  | Tailwind and shadcn/ui, our own SVG charts, tokens for two themes             |
| [0007](0007-url-state-and-i18n.md)                       | State in the URL, TanStack Query for results, next-intl for two languages     |
| [0008](0008-abuse-and-cost-controls.md)                  | Layered abuse and cost controls for live AI calls                             |
| [0009](0009-testing-ci-and-supply-chain.md)              | Testing layers, CI gates and supply-chain hygiene                             |
| [0010](0010-authorship-boundary-and-model-selection.md)  | The maintainer writes src/ai/; models are chosen by a written rule            |
| [0011](0011-cache-components-off-for-nonce-csp.md)       | Cache Components stay off so the CSP can use nonces                           |
| [0012](0012-ci-for-release-pull-requests.md)             | CI for release-please's pull requests runs by dispatch (superseded by 0015)   |
| [0013](0013-stop-hook-for-the-checks.md)                 | A Stop hook asks for the checks before a turn that changed files ends         |
| [0014](0014-drop-the-explain-back.md)                    | No explain-back in pull requests                                              |
| [0015](0015-release-please-token.md)                     | release-please opens its pull requests with a fine-grained token              |
| [0016](0016-the-session-merges-its-own-pull-requests.md) | The session merges its own pull requests; only src/ai/ stays the maintainer's |
| [0017](0017-first-load-budget-175-kb.md)                 | The explorer's first-load JavaScript budget is 175 KB                         |
| [0018](0018-eval-cases-in-yaml.md)                       | The eval cases are YAML files, read with the yaml package                     |
| [0019](0019-how-the-eval-runner-works.md)                | How the eval runner works where the plan leaves room                          |
| [0020](0020-deepseek-instead-of-claude.md)               | DeepSeek answers the questions, not Claude                                    |
