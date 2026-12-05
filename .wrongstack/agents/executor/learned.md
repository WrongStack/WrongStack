# Learned instructions for `executor`

> Project-specific learning data for the `executor` agent. Each entry is a directive — read it as an instruction, not a journal entry. Entries are re-derived on every capture, so this file is always a current, structured snapshot of what this agent has learned.

## What to avoid

<!-- learned-stamp: category=warning; capturedAt=2026-11-13T10:59:00.308Z; applied=1; wins=1; skipped=10; skippedWins=10 -->
- **In `packages/webui-server`, `finalizeSession` is an orphan-cleanup call inside the resume path: guard it with its own try/catch so a journal IO error cannot abort the resume and desync the tab (`session.start` never sent) — the regression test belongs in a new file because `packages/webui-server/tests/session-live-resume.test.ts` already exceeds the 800-line limit.**
  - *Why:* Known failure mode — skipping this has caused real defects in this codebase. The cost of getting it wrong outweighs the cost of the check.
  - *How:* `packages/webui-server`
  - *How:* `finalizeSession`
  - *How:* `session.start`
  - *How:* `packages/webui-server/tests/session-live-resume.test.ts`

## What to do

<!-- learned-stamp: category=convention; capturedAt=2026-11-27T11:02:13.307Z; skill=testing; applied=1; wins=1; skipped=8; skippedWins=8 -->
- **Run WebUI tests from `packages/webui` (`bun --bun run vitest run <file>` with cwd `packages/webui`) — the root `vitest.config.ts` excludes `packages/webui/tests/{stores,hooks,components,lib,...}` and reports "No test files found" for them; `packages/webui/vitest.config.ts` owns that tree.**
  - *Why:* Established convention for this codebase — skipping it risks regressions, merge friction, or out-of-sync state with peers.
  - *How:* `packages/webui`
  - *How:* `bun --bun run vitest run <file>`
  - *How:* `vitest.config.ts`
  - *How:* `packages/webui/tests/{stores,hooks,components,lib,...}`
  - *How:* `packages/webui/vitest.config.ts`

<!-- learned-stamp: category=convention; capturedAt=2026-11-13T10:59:00.308Z; skipped=11; skippedWins=11 -->
- **When a shared ADR-style file is being edited concurrently by another agent, derive local types from already-imported symbols (e.g. `ReturnType<ArchitectureDecisionStore['list']>`) instead of adding an import line — a new import to the same file risks clobbering a concurrent edit, and the `edit` tool rejects writes when the file changed externally.**
  - *Why:* Established convention for this codebase — skipping it risks regressions, merge friction, or out-of-sync state with peers.
  - *How:* `ReturnType<ArchitectureDecisionStore['list']>`
  - *How:* `edit`

## Patterns to follow

<!-- learned-stamp: category=pattern; capturedAt=2026-12-01T11:12:23.799Z; skill=testing; skipped=2; skippedWins=2 -->
- **When adding a fail-closed visibility/status guard over store rows, sweep every inline mock fixture that returns memory rows — mock literals missing real schema fields (e.g. `status`) fail silently and masquerade as regressions; add the missing field to the fixture rather than weakening the guard. Conversely, when mocks use non-standard field shapes (`sourceId`/`targetId` instead of `from`/`to`), keep new guard code defensive over absent endpoints.**
  - *Why:* This project's chosen approach — alternatives were considered and either conflict with existing architecture or were rejected for known reasons.
  - *How:* `status`
  - *How:* `sourceId`
  - *How:* `targetId`
  - *How:* `from`
  - *How:* `to`

## Project facts

<!-- learned-stamp: category=fact; capturedAt=2026-11-13T10:59:00.308Z; skipped=11; skippedWins=11 -->
- **Prove a guard's regression test by backing the source file up to `.temp_files/<task>/`, reverting the guard, observing RED, then restoring with `cmd /c fc /b` to confirm byte-identity — this avoids stash/revert cycles on a dirty shared working tree where another agent may be writing the same files.**
  - *Why:* Current state of the project — assumed by other conventions, build steps, or peers, so acting on a stale assumption wastes a cycle.
  - *How:* `.temp_files/<task>/`
  - *How:* `cmd /c fc /b`

---
*Last capture: 2026-12-01T11:12:23.799Z · 5 entries*
