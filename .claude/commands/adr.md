---
description: Write a new architecture decision record from the template
argument-hint: <decision title>
---

Create a new ADR for: $ARGUMENTS

1. Find the highest number in `docs/adr/` and use the next one, four digits
   (`docs/adr/0012-short-slug.md`).
2. Copy the structure of `docs/adr/template.md`: Status, Date (today), Context, Decision,
   Consequences, and Alternatives considered.
3. Write the context from what actually forced the decision: quote the plan section it
   follows or departs from, and any version, limit or error message involved.
4. When the ADR records a departure from docs/plan.md (plan 0.1), say which section and why the
   chosen option is the closest one that keeps its intent.
5. Add the ADR to the list in `docs/adr/README.md`.
6. If the decision adds a dependency, name the package and its exact version (CLAUDE.md: no new
   dependency without an ADR).
