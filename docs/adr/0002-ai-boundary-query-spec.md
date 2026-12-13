# ADR 0002: The model returns a QuerySpec; code does everything else

- **Status:** Accepted
- **Date:** 2026-12-13
- **Plan:** sections 1, 3 (AI boundary, AI features), 7.3, 7.8, 7.9, 10.4

## Context

Lupa answers questions about bank transactions in natural language. Letting a model write SQL,
or read the transactions, would make every answer only as safe and as correct as the model, and
would make evaluation a matter of comparing text.

## Decision

The model's only job in a question is to return one of three things, as typed data:

- a **QuerySpec**: the same object the filter controls produce;
- a **clarify** choice between 2–4 QuerySpecs on one dimension;
- an **unsupported** reason from a fixed list.

Ordinary code validates the outcome (Zod and `validateSpec`), compiles the spec to parameterized
SQL, and runs it as a read-only role. The model never writes SQL and never sees a transaction.
It has one read-only tool, merchant lookup. Explain receives facts computed by code, and every
number it writes is checked against them before the text stays on screen. Users see only fixed,
localized messages, apart from that checked Explain text.

## Consequences

- Prompt injection can at worst produce a wrong but valid spec, which the visible filter
  controls expose and the user can edit (plan 10.4).
- Every answer is reachable without AI, through the same controls.
- Evals execute specs with the reference engine and compare results, so two different specs
  with the same result both pass (plan 9.3).
- The spec language limits what can be asked; questions outside it get `unsupported` or a
  clarify, never a guess. Growing it means a schema change, new interpretation rules and new
  eval cases together.

## Alternatives considered

- **Text-to-SQL:** more expressive, but unsafe by construction and hard to evaluate.
- **Retrieval over transactions:** sends data to the model and turns arithmetic into generation.
- **An agent with several tools:** more moving parts and cost for the same questions (non-goal in
  plan 2).
