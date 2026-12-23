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

## Behavioral checks and complexity

`bun run check:adr-behavior` runs a fixed set of Vitest suites on every PR:
turn completion and read authorization, Kanban companion policy, help delegation,
regex ambiguity and Telegram standby. Package boundaries run in the adjacent PR
step. These tests supplement the read-only ADR checker. They do not execute
commands from decisions, change review status or certify manual requirements.

`bun run report:complexity` prints JSON for the agent loop, turn policy and CLI
execution wiring, ordered by estimated cyclomatic complexity then physical span.
Each function starts at one. Conditions, loops, non-default cases, catches and
short-circuit operators add one each. Nested functions have their own scores;
their lines still count toward the enclosing span. Use the report to prioritize
review, not as a threshold or a replacement for the architecture checks.

## Non-Obvious Gate Mechanics

- **Freshness gate**: `check:architecture` compares git commit timestamps (not mtimes) of `docs/reports/` against `architecture/`, `packages/`, and `apps/`. Regenerate both report files together with `bun run report:architecture`. Shallow clones (`fetch-depth: 1`) skip this gate; CI must use `fetch-depth: 0`.
- **Core layer ratchet**: `bun run check:core-layers` forbids upward imports (including `import type`) inside `packages/core/src`. Fix by moving shared contracts to `@wrongstack/contracts` or inverting behind a port, then run `bun run check:core-layers:sync`.
- **Lint warning ratchet**: `bun run check:lint-warnings` fails on both new warnings and un-ratcheted fixes; regenerate with `bun scripts/check-lint-warnings.mjs --print-baseline > architecture/lint-warning-baseline.json`.
- **Exceptions**: Every entry in `exceptions.json` requires a stable ID, rule kind, exact scope, owner, concrete reason, introduction/review dates, removal condition, and canonical task ID. Expired or stale records fail CI.
