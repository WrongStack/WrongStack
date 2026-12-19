# Automation Studio

[Roadmap](ROADMAP.md) · [Release queue](NEXT-DEVELOPMENTS.md) · [Agent and release rules](HANDOFF.md)

Make the existing [automation worker](../subcommands/automation.md) usable through a guided project UI. Inspect [job contracts](../../packages/runtime/src/automation/contracts.ts), [scheduling](../../packages/runtime/src/automation/schedule.ts), [filters](../../packages/runtime/src/automation/github-filters.ts) and [Loom](../loom.md).

**Boundary.** Use the current service as the source of job state. No second scheduler, public worker endpoint, implicit trust, or new dispatch power for Kanban Companion. Preserve existing CLI jobs.

Each heading is one proposed version. Dependencies are minimum technical prerequisites; release order follows the queue. The named specialty is a suggested role, not an assignment.

## AS-01

**R25 — Worker and job inspector** · WebUI / runtime · Requires: EA-03

Expose a read-only project view of worker connectivity, job revision, queue depth, recent results and next scheduled run. Distinguish offline from no jobs.

- [ ] **Acceptance:** An existing CLI job appears with matching history after reconnect; opening the view launches nothing.
- [ ] **Boundary test:** Switching projects clears prior results before loading the new scope. Sensitive environment values are absent.
- **Recovery:** Hide the inspector and keep CLI management.

## AS-02

**R26 — Interval job editor** · Forms / service · Requires: AS-01

Create, edit and preview a disabled interval job using existing validation. Show image, provider, secret references, limits, independent checks and upcoming times. Require a separate enable action.

- [ ] **Acceptance:** Save a daily job, read it back through CLI and explicitly enable it. Editing creates a new revision without changing previous runs.
- [ ] **Boundary test:** Invalid intervals and stale saves explain conflicts; preview cannot launch a worker.
- **Recovery:** Disable the job and restore the prior reviewed settings as a new revision.

## AS-03

**R27 — Event rule builder** · Events / UI · Requires: AS-02, CR-03

Configure supported GitHub events and branch, label, mention, draft, bot and conclusion filters. Show match reasons using sanitized examples through the same filter evaluator as intake.

- [ ] **Acceptance:** A failed-check example matches the saved rule; a successful check does not. Preview and actual decisions agree.
- [ ] **Boundary test:** Missing required fields do not match. Preview neither persists event bodies nor queues jobs.
- **Recovery:** Disable the event rule without removing other schedules.

## AS-04

**R28 — Calendar schedules** · Scheduler · Requires: AS-02

Offer daily and weekly local times with named time zones, upcoming UTC previews and explicit daylight-saving rules. Coalesce missed ticks; preserve interval semantics for legacy jobs.

- [ ] **Acceptance:** A repeated local hour runs once at its first occurrence; a skipped time moves to the next valid instant. Restart creates at most one catch-up.
- [ ] **Boundary test:** Reject unknown zones. Older workers must not interpret a calendar job as an interval.
- **Recovery:** Disable calendar jobs before downgrade; show an explicit interval alternative.

## AS-05

**R29 — Run controls and limits** · Operations UI · Requires: AS-03, AS-04

Provide pause, resume, cancellation and explicit retry with audit reasons. Show permitted actions, elapsed time, cost coverage, artifact references and check outcomes. Separate pause of future intake from cancellation.

- [ ] **Acceptance:** Pause prevents new starts; cancelling a live job releases its resources. Retry creates one linked run with fresh authorization.
- [ ] **Boundary test:** A stale UI cannot restart a disabled revision or reuse a publication approval. Failed checks remain visible on successful executions.
- **Recovery:** Remove UI controls and use service-level pause and cancellation.

## AS-06

**R30 — Reviewed template gallery** · Workflow authoring · Requires: AS-05, PC-03

Offer inert drafts for CI investigation, PR review, documentation maintenance, issue triage, engineering health and release readiness. Show missing capabilities, expected effects and limits; use reviewed Loom references where available.

- [ ] **Acceptance:** Selecting a template previews settings and saves only a disabled draft. Missing prerequisites are named rather than silently ignored.
- [ ] **Boundary test:** A changed workflow revision requires review. Selection cannot install, trust, run or publish a workflow.
- **Recovery:** Unlist a template without changing existing pinned jobs.

## AS-07

**R31 — Persistent worker operations** · Runtime operations · Requires: AS-05

Document and surface a supervised self-hosted worker profile, readiness checks, restart recovery, owner contact and stale-worker warnings. Keep loopback controls and existing isolation.

- [ ] **Acceptance:** Restart an isolated test worker mid-queue and reconcile pending work without duplicate execution. Show last successful contact.
- [ ] **Boundary test:** An unavailable sandbox, untrusted image or missing secret reference blocks launch with a redacted diagnostic.
- **Recovery:** Drain or cancel work, stop the supervised worker and return to manual operation.
