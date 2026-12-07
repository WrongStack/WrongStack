# WrongStack Architecture Rules

Dependency direction and package boundaries are enforced by executable checks rather than prose:

- **Core rank ladder & upward-edge ratchet**: [`architecture/core-layers.json`](../architecture/core-layers.json), enforced by `bun run check:core-layers` (and `bun run check:architecture`). Ranks flow downward only (`composition → features → agent → services → primitives → @wrongstack/contracts`); any new upward edge—including `import type`—fails CI.
- **Internal layer, cycle, and cross-package boundary tests**: [`packages/core/tests/architecture/package-boundaries.test.ts`](../packages/core/tests/architecture/package-boundaries.test.ts) (`bun --bun run vitest run packages/core/tests/architecture/package-boundaries.test.ts`).
- **Public subpaths**: Authoritative export map lives in [`packages/core/package.json`](../packages/core/package.json); `@wrongstack/core` must never import higher-level packages (`@wrongstack/cli`, `coordination`, `sdd`, `chronicle`, `goal`, `worktree`, `tools`, `builtin-plugins`).
- **Gate mechanics & exception schema**: [`architecture/README.md`](../architecture/README.md).
