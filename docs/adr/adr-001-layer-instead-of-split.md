# Architecture Decision Record — 001: Layer Instead of Split

| Field | Value |
|---|---|
| **Date** | 2026-05-20 |
| **Status** | Accepted (rationale revised 2026-12-31) |
| **Deciders** | WrongStack core team |
| **Supersedes** | — |
| **Superseded by** | — |

## Context

`@wrongstack/core` is layered internally: `packages/core/src` holds ranked areas
(`core`, `execution`, `storage`, `security`, `observability`, …) that may import
their own layer or any lower one, but never a higher one. The rank ladder is
declared in `architecture/core-layers.json` and enforced by
`bun run check:core-layers`; package-level boundaries are enforced by
`packages/core/tests/architecture/package-boundaries.test.ts`.

The DI kernel (Container, Pipeline, EventBus, RunController, TOKENS) and the
shared type vocabulary, including `WrongStackError`, now live in the lower
`@wrongstack/contracts` package (`packages/contracts/src/kernel/`,
`packages/contracts/src/types/errors.ts`). `packages/core/src/kernel/` no longer
exists; `packages/contracts/src/kernel/container.ts` imports `WrongStackError`
from `../types/errors.js` inside its own package.

The original question (2026-05-20) was whether to extract the kernel from core
into a standalone `@wrongstack/kernel` package. At the time, the kernel was
still a `core` subdirectory whose runtime import of `WrongStackError` from
core's `types/` would have required `types/` to become a peer dependency, or
`WrongStackError` to be duplicated. Moving the kernel down into
`@wrongstack/contracts` removed that entanglement without creating a new
package boundary, so the original extraction rationale no longer describes the
tree.

## Decision

**Rejected**: Extract a standalone `@wrongstack/kernel` package at this time.

**Accepted**: Enforce strict internal layering rules through automated checks
rather than through package boundaries. The kernel lives in
`@wrongstack/contracts`, one rank below every `@wrongstack/core` area, and
`@wrongstack/core` imports it as an ordinary package dependency. The rank ladder
in `architecture/core-layers.json` and the package-boundary test in
`packages/core/tests/architecture/package-boundaries.test.ts` enforce the rule.

## Reasons

### Why the kernel was not extracted into its own package

- **The entanglement that blocked it is gone.** `WrongStackError` and the kernel
  now sit in the same package, so the kernel has no runtime dependency on a
  higher layer.
- **Layering is now declared, not inferred.** `architecture/core-layers.json`
  ranks `contracts` (rank 0) below `primitives`, `services`, `agent`,
  `features` and `composition`, and `bun run check:core-layers` fails on any
  upward edge, including type-only imports. Existing upward edges are baselined
  and may only shrink.
- **A standalone package would duplicate the shared vocabulary.** `Container`,
  `Pipeline` and `TOKENS` are consumed together with the type vocabulary;
  splitting them would mean either two packages with overlapping types or a
  third types-only package (`@wrongstack/kernel-types`) holding types nothing
  else needs.

### Why this still satisfies the original intent

The decision's goal was a layered core with no upward dependency, enforced
automatically. That goal is now met more directly than the 2026-05-20 proposal
described: the kernel is physically below every core area, and the rule is
checked mechanically rather than by convention.

## Consequences

### Positive

- No package boundary overhead for a dedicated kernel package (version negotiation,
  CI pipelines, publish steps)
- `WrongStackError` stays where it logically belongs — the shared error
  hierarchy next to the kernel that raises it
- Internal layering is enforced by an executable rank ladder — see
  `docs/architecture-rules.md`
- The kernel is reusable by any package below core without dragging the core
  error hierarchy along

### Negative

- `@wrongstack/contracts` now carries both the shared type vocabulary and the
  DI kernel, so it grows on two axes
- The rank ladder in `architecture/core-layers.json` must be maintained as core
  areas are added or renamed
- Moving the kernel into contracts was a breaking change for any code that
  imported it from core

## Alternatives Considered

1. **Move `WrongStackError` into `kernel/errors.ts`** — Would require updating
   42+ import references across core, breaking every subdirectory that
   currently imports from `../types/errors.js`. Not worth it.
2. **Create `@wrongstack/kernel-types` package** — A package containing only
   type definitions that kernel needs. Over-engineered; adds complexity
   without solving a real problem.
3. **Extract `@wrongstack/kernel` and accept it depends on `@wrongstack/core`** —
   Would create an inverted dependency (kernel depends on core), defeating the
   purpose of extraction.
4. **Keep the kernel inside `@wrongstack/core`** — Superseded by the
   2026-10-24 move of the kernel and the shared types into
   `@wrongstack/contracts`.

## When to Re-evaluate

Extract `@wrongstack/kernel` (or `@wrongstack/kernel-types`) as a separate
package becomes the right move when:

1. `@wrongstack/contracts` grows so large that the DI kernel and the type
   vocabulary should ship on separate cadences, OR
2. A concrete external need emerges (e.g. a standalone tool that needs
   Container/Pipeline without the full contracts surface)

The original trigger — refactoring `WrongStackError` into a minimal error
module — is obsolete: the error type and the kernel that raises it now live in
the same package.

## Enforcement

- See `packages/core/tests/architecture/package-boundaries.test.ts` and
  `docs/architecture-rules.md`.
- The rank ladder that enforces the rule lives in `architecture/core-layers.json`
  (`bun run check:core-layers`).
