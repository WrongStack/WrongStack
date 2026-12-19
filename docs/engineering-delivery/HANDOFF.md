# Agent handoff and release protocol

Read the [roadmap](ROADMAP.md), [queue](NEXT-DEVELOPMENTS.md), initiative introduction, and exactly one assigned card. Each card is a release contract. Its heading is the stable issue key; its acceptance cases are minimum evidence, not a complete test suite. A specialist suggestion is not an assignment.

## Claim a package

1. The coordinator checks the previous release evidence, technical dependencies and applicable decisions. Use one issue per ID. Check for an existing issue before creating anything; only use external systems when authorized.
2. Record one accountable owner, reviewer, baseline tag and commit, affected paths and exclusions in the issue. The coordinator updates the queue; implementation agents do not compete over the queue or version files. Keep detailed check results in the issue, not duplicate status checklists.
3. Work against the last verified release. Only one package enters implementation at a time. Other agents may review, research or prepare fixture descriptions independently, but must not introduce code from a later slot. Protect unrelated changes and use isolated worktrees when needed.
4. Confirm the named files still own the behavior. Trace one caller and one consumer. If an earlier release changed the contract, document the discrepancy before writing. Do not silently absorb a dependency into the current release.

**States:** Planned → Ready → In progress → Review → Release ready → Released. Use Blocked with reason, responsible role and reopening condition at any gate. A maintainer can explicitly defer a conditional package; document the decision, keep its ID and skip only if no remaining prerequisite depends on it. A failed gate does not advance the queue.

If a package cannot ship independently, stop before coding. Have the coordinator split it into stable suffixed IDs, each with a user-visible result, dependencies, tests, recovery and its own release slot. Update affected links and gates. Never renumber released IDs, release a stub or bundle the pieces into one version.

## Copyable assignment brief

> Work only on the assigned package ID from docs/engineering-delivery/NEXT-DEVELOPMENTS.md. Read its linked card, initiative boundary, ROADMAP.md and HANDOFF.md. Confirm the baseline release, prerequisite evidence, decision gates and authorized paths. Restate the observable change, non-goals and failure test. Implement only that outcome with focused tests and user documentation. Preserve existing defaults and authority. Report evidence, limitations and rollback to the reviewer. Do not bump versions, publish, push, or start another package.

## Evidence required before release

- [ ] Show the package outcome using the shipped entry point, not just an internal helper. Provide the exact reproduction steps and expected result.
- [ ] Test both card cases against deterministic fixtures. For persistence, restart and replay. For writes, test denial, cancellation and stale state. For UI, test keyboard access, empty, loading, failure and recovery states. Use isolated data; never require production credentials.
- [ ] Exercise the last released client or data format where relevant. Keep new fields additive and handle unavailable capabilities. Describe upgrade and rollback; prove previous behavior still works with the new feature unused.
- [ ] Add usage and troubleshooting notes. Run relevant focused tests, then the required repository checks including `bun run typecheck`, `bun run test` and `bun run docs:check` as applicable. Run expensive checks sequentially. Record failures or unrun checks; no unchecked release claims.
- [ ] Independent reviewer reproduces a positive and negative case, checks the diff against the authorized scope and ADRs, and records the reviewed commit. Changed code invalidates stale review evidence.

## One version per package

The release owner follows the current [release checklist](../release.md) and [release process](../release-process.md). These instructions summarize gates; they never grant permission to commit, tag, push or publish.

1. Select the next available SemVer at cut time, after checking the actual published baseline and intervening hotfixes. Assess compatibility, not the queue number. A breaking change requires separate maintainer review. Include only this package, its tests, documentation and mandatory release metadata.
2. Follow `bun run version:set X.Y.Z`, synchronize changelog, README and website surfaces, then `bun run release:prepare` as specified by the checklist. Review generated changes. On the exact authorized release commit run `bun run release:check`. Any subsequent change requires a new gate run.
3. With explicit release authority, follow the annotated `vX.Y.Z` GitHub Releases path. No npm publication. A successful build, merge or tag alone is not Released.
4. Verify the published assets and checksums, installed version and package smoke case in an isolated profile. Record the release URL, tag, commit and evidence outside the frozen candidate. Update the queue in a subsequent documentation change, never by rewriting the tag. Only now unlock the next implementation.
5. On failure, hold the queue. Apply card recovery, preserve audit history and diagnose the exact failed gate. If already published, document impact and use a separately authorized corrective version. Never replace a published tag. Recheck dependent assumptions before resuming.

## Handoff record

Write a short issue comment with these fields. A new agent must be able to resume without the original chat.

| Field | Required information |
|---|---|
| Identity | Package ID, slot, owner, reviewer, issue, PR, base and reviewed commit |
| Scope | Changed behavior and files, omitted work and reasons |
| Contract | Inputs, outputs, schema compatibility, source of authority and decision references |
| Verification | Commands, runtime, fixtures, expected versus actual results and evidence links |
| Operations | Enablement, safe stop, recovery rehearsal and irreversible effects |
| Release | Proposed note, gate status, actual version and verified artifact when available |
| Transfer | Remaining risks, blocker owner, last safe checkpoint and next eligible ID |

**Example handoff boundary:** EA-01 returns a source inventory and a redacted diagnostic result. EA-02 receives that result plus the tested legacy fixture. EA-01 must not invent identity bindings just to make the diagnostic look complete.
