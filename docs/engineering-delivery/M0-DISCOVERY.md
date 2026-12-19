# M0 discovery: what can one session prove?

**Status: M0 closed for EA-01 implementation only.** Inspected 2026-12-18 at `272a5a6c7feb9cb4b9e763147c2071a9124a247d`. This is a source trace, not a live run or a release. See the [queue](NEXT-DEVELOPMENTS.md), [EA-01 card](01-attribution.md#ea-01) and [handoff rules](HANDOFF.md).

**Recommendation:** Release a local evidence inventory first. It should answer “Which records can support a later attribution claim?” It must not claim “This session produced this merged PR.” The worker result can carry a session reference, but that is not proof of the originating developer session. M0 should not close until the maintainer agrees on that boundary.

## Existing surfaces and proposed delta

[Chronicle](../subcommands/chronicle.md) already exposes status, event queries and derived metrics. [Audit](../subcommands/audit.md) checks a tool log's integrity. [Automation](../subcommands/automation.md) already inspects a run and its PR. None of those documented views alone answers whether a selected local session has enough evidence to link those sources safely. Recheck the installed binary and current CLI dispatch before reserving a command name.

Prefer a single noninteractive CLI action near Chronicle over a new service. Use a separate early read path if ordinary startup would create files, update indexes or launch daemons. If a safe reader does not exist for a source, mark it unavailable; do not silently initialize it. No network, provider calls, GitHub refresh, repair, SAGE writes or HQ export.

## Evidence inventory

Line numbers below refer to the inspected revision. Test links identify existing coverage to consult, not passing results for the proposed diagnostic.

| Stage | Producer and reader | Persisted fields and lifetime | Limit and relevant test |
|---|---|---|---|
| Interactive session | [FileSessionWriter](../../packages/core/src/storage/file-session-writer.ts) line 51 → [DefaultSessionReader](../../packages/core/src/storage/session-reader.ts) line 39 | Project-scoped session events and summaries, retained with session history. Resolve the exact session including its date shard. | Summary availability does not prove complete event history. [Reader tests](../../packages/core/tests/storage/session-reader.test.ts) lines 66–116 cover selection, not no-write startup. |
| Chronicle tasks | [Event ingestion](../../packages/chronicle/src/metrics-ingest-events.ts) → [metrics schema](../../packages/chronicle/src/metrics-schema.ts) lines 239–251 | SQLite projection `task_outcomes` keyed by `task_id`; includes `session_id`, `run_id`, `board_id`, `agent_id`, status and retries. Derived state can lag the journal. | Empty IDs are allowed. A task row is not a full run history. [Metrics tests](../../packages/chronicle/tests/metrics-store.test.ts) line 37 cover incremental ingestion. |
| File evidence | Same ingestion → metrics schema lines 252–272 | `file_lineage` keyed by `event_id` includes task, session, run, logical request and provenance confidence. Retained in the project projection. | A file event is not a commit. Never expose stored paths in this report. [Lineage test](../../packages/chronicle/tests/metrics-store.test.ts) line 205. |
| Provider activity | Ingestion lines 171–177 → metrics schema lines 221–238 | `provider_daily` aggregates attempts, retries and usage by day, provider and model. Metrics schema constant is 6 at line 12; inspect actual stored version, not just this constant. | No session key in this aggregate. Never allocate its totals to a session. [Provider fallback test](../../packages/chronicle/tests/metrics-store.test.ts) line 254. |
| Worker output | [Result normalization](../../packages/runtime/src/automation/result.ts) lines 119–122 → [AutomationRun](../../packages/runtime/src/automation/contracts.ts) lines 35–62 | Version 1 result has nullable `sessionId`, bounded to 256 characters. State version 1 stores runs with `id`, `jobId`, `subjectKey`, `deliveryKey`, status and optional result. Retention follows automation history. | Treat a matching string as a candidate only. No contract here establishes that a sandbox session is the initiating host session. Extend [result tests](../../packages/runtime/tests/automation-result.test.ts) with null and bounded-ID cases when implementing. |
| PR preparation and publication | [PR service](../../packages/runtime/src/automation/pull-request.ts) lines 32–86 → stored plan and receipt | Per-run `pull-request.json`; preparation reads patch, run and verification artifacts. The plan identifies a repository; the receipt identifies PR number and commit. Availability depends on retained artifacts. | A plan is not a receipt. A receipt is not a merge. [PR tests](../../packages/runtime/tests/automation-pull-request.test.ts) lines 240–275 separate preparation from proof. |
| CI repair | PR service `followUp` lines 597–616 → run state | Last observed CI commit and fingerprint, `followUpRunId` and child `continuationRunId`. These links are scoped to retained run history. | `followUp` refreshes CI and can enqueue work. Never call it for diagnosis. [Status SHA tests](../../packages/runtime/tests/automation-pull-request-status-sha.test.ts) are adjacent coverage. |
| Merge observation | [GitHub client](../../packages/webui-server/src/server/github-client.ts) line 388 → [repository protocol](../../packages/webui-protocol/src/github-repository.ts) line 28 | The mapped `merged` flag derives from `merged_at`. This view alone is not a durable timeline or a timestamped history. | EA-06 needs explicit observation and stale-event tests. The EA-01 offline result must not manufacture a merge timestamp. |

## Trace one workflow without guessing a join

Use the previously documented [draft publication and CI repair](../desktop-v2-validation.md) at lines 5526 and 5578 as the workflow reference. The following identifiers are synthetic; no private history was inspected.

1. Session S in project P has a provider event. A Chronicle task T references S and run L. File event E references T. These support scoped activity, not authorship of a remote change.
2. Automation run A has a result naming worker session W. Even if W resembles S, there is no verified S → A edge in this trace. Stop the session attribution here. Do not equate L with A or use the nearest timestamp.
3. Independently, A's local plan and receipt identify repository R, PR 12 and head H1. A failure at H1 has fingerprint F. Follow-up B points to A, not to whichever job ran last. A reviewed update can advance PR 12 to H2.
4. F does not describe H2. Without a fresh merge observation neither a successful repair nor a closed branch proves a merge. Keep the two chains separate until an authoritative link exists.

## EA-01 issue brief

**Proposed title:** EA-01 — Inspect evidence for one local session without modifying state. **Suggested owner:** CLI / Chronicle. **Reviewer:** storage maintainer independent of the author. **Prerequisite:** M0 sign-off. **Release:** R01 only.

Input is one explicit session identifier scoped to the current project, never a free-form path. Output one row per source: source class, observed format version if available, availability, session linkage and a bounded reason. Keep availability separate from linkage: a readable aggregate may still be unlinked. An unknown version is not a version mismatch. Do not print raw errors, event bodies, conversation text, filenames, account details, patch data or environment values.

| Synthetic case | Expected evidence |
|---|---|
| S has provider evidence and an exact task reference; A belongs to W | Session evidence present, task linked, automation unlinked. No PR credited to S. |
| Only daily provider totals remain | Aggregate available; per-session usage unknown, never zero or a share of the total. |
| Old session with no Chronicle installation in a non-Git directory | Read what exists; identify missing sources and unavailable repository context. No new directories. |
| Newer SQLite version or locked source | Name the unsupported or inaccessible source without migration, retry loops or a raw error dump. |
| Another project has the same session suffix | No lookup or disclosure outside P. Reject ambiguous or invalid selection. |
| Receipt missing or superseded by H2 | No publication claim from a plan; no current CI verdict from H1. |

**Proof required from the future implementation agent:** Run the actual CLI entry point twice against an isolated synthetic profile. Compare file lists and hashes in both profile and project before and after, including sidecars. Instrument attempted writes, connections and process launches so transient effects cannot escape the comparison. Seed recognizable private text in fixture payloads and check both output streams. Repeat with unavailable optional sources. Record the exact baseline, commands and results. These are acceptance tests to build, not checks executed during discovery.

## Decision record before assigning R01

- [x] Discovery: document source owners, evidence boundaries, existing interfaces and synthetic cases.
- [x] Independent model cold read (2026-12-18, roadmap and card only): report available versions and missing joins, never equate missing evidence to zero; compare files, hashes and modification times and check for daemon startup. Clarify selection, output and SQLite side effects.
- [x] Maintainer authorized EA-01 implementation after review. Local tracking brief above; baseline `272a5a6c7f`. Use `wstack chronicle evidence <session-id>` and metadata-only JSON. Release control stays with the maintainer; no publication authorization.
- [x] Coordinator checked local tag `v1.8.16` and current CLI sources: no equivalent Chronicle evidence action. Identity binding, lineage creation, pricing and remote refresh remain outside R01.
