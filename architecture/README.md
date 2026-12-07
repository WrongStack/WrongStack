# Architecture Health Registry

Machine-readable inputs for WrongStack architecture verification (`registry.json`, `exceptions.json`, `core-layers.json`, `lint-warning-baseline.json`, `test-skip-budget.json`).

## Commands

```bash
bun run check:architecture
bun run check:test-inventory
bun run check:test-skips
bun run check:test-types
bun run check:lint-warnings
bun run check:build-manifest
bun run report:architecture
```

## Non-Obvious Gate Mechanics

- **Freshness gate**: `check:architecture` compares git commit timestamps (not mtimes) of `docs/reports/` against `architecture/`, `packages/`, and `apps/`. Regenerate both report files together with `bun run report:architecture`. Shallow clones (`fetch-depth: 1`) skip this gate; CI must use `fetch-depth: 0`.
- **Core layer ratchet**: `bun run check:core-layers` forbids upward imports (including `import type`) inside `packages/core/src`. Fix by moving shared contracts to `@wrongstack/contracts` or inverting behind a port, then run `bun run check:core-layers:sync`.
- **Lint warning ratchet**: `bun run check:lint-warnings` fails on both new warnings and un-ratcheted fixes; regenerate with `bun scripts/check-lint-warnings.mjs --print-baseline > architecture/lint-warning-baseline.json`.
- **Exceptions**: Every entry in `exceptions.json` requires a stable ID, rule kind, exact scope, owner, concrete reason, introduction/review dates, removal condition, and canonical task ID. Expired or stale records fail CI.
