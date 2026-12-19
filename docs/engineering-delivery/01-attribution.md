# Engineering Attribution Foundation

[Roadmap](ROADMAP.md) · [Release queue](NEXT-DEVELOPMENTS.md) · [Agent and release rules](HANDOFF.md)

A developer can explain one task from local execution to GitHub disposition without running HQ. Start with [Chronicle metrics](../../packages/chronicle/src/metrics-schema.ts), [ingestion](../../packages/chronicle/src/metrics-ingest-events.ts), [session events](../session-logging-events.md) and [automation](../subcommands/automation.md). Daily provider totals are not individual charges. Inspect actual producers before choosing keys.

**Boundary.** Keep the original EA-01 through EA-10 planning IDs. The audit and validation now ship as useful diagnostics; privacy applies from the first release, not just EA-09. No organizational export here.

Each heading is one proposed version. Dependencies are minimum technical prerequisites; release order follows the queue. The named specialty is a suggested role, not an assignment.

## EA-01

**R01 — Existing evidence report** · CLI / Chronicle · Requires: M0

Add a read-only local diagnostic listing source availability, schema versions and missing joins for a selected session. Document producer, reader, lifetime and test for each field. Do not start a daemon or backfill history.

- [ ] **Acceptance:** A session with provider evidence identifies the source and gaps without printing prompt content.
- [ ] **Boundary test:** A missing journal, old session or non-Git folder reports unavailable, not zero activity; compare before/after files.
- **Recovery:** Withdraw the diagnostic; sources remain untouched.

## EA-02

**R02 — Identity inspection** · Contracts / identity · Requires: EA-01

Show project, repository, actor and optional organization/team binding with provenance in the diagnostic. Use trusted profile bindings and canonical repository IDs where available, not machine names, email guesses or paths.

- [ ] **Acceptance:** Two worktrees of one repository resolve to the same repository; different developers on one device stay distinct.
- [ ] **Boundary test:** A fork with the same name stays separate; ambiguous team membership remains unattributed.
- **Recovery:** Ignore optional bindings and show unknown; keep old sessions readable.

## EA-03

**R03 — Work and run lineage** · Core / Fleet · Requires: EA-02

Expose a local tree of work, session, leader and child run IDs, with optional Goal, task and automation references. Capture new links at host boundaries; preserve failed and cancelled nodes. No new dispatch path.

- [ ] **Acceptance:** Resume one work item and show two runs under one root; replaying a child event adds no node.
- [ ] **Boundary test:** An orphan remains visible; cycles cannot hang traversal or cross project boundaries.
- **Recovery:** Stop producing links; retain a flat session view.

## EA-04

**R04 — Cost breakdown** · Provider accounting · Requires: EA-03

Show per-attempt usage, provider, model, stage, price basis and known subtotal. Count billed retries and specialist calls once; exclude parent summaries. Preserve unknown, subscription and local categories.

- [ ] **Acceptance:** Synthetic leader $1, worker $2 and retry $0.25 total $3.25 even with a repeated worker record and parent rollup.
- [ ] **Boundary test:** An unpriced call makes coverage partial. A later invoice replaces the matching estimate in the combined figure, never adds to it.
- **Recovery:** Fall back to usage counts without changing original price evidence.

## EA-05

**R05 — Local delivery receipt** · Runtime / worktree · Requires: EA-03, EA-04

Join work to evidenced commit or candidate tree, changed-file count, check results and charge coverage in a readable receipt. Distinguish an uncommitted candidate from a published change.

- [ ] **Acceptance:** A verified candidate reports the exact tested tree and cost; the later recorded commit links to that tree.
- [ ] **Boundary test:** A successful run with a failed test is not verified. An unrelated commit on the same branch is not attributed.
- **Recovery:** Return to separate session and check views; no Git mutation.

## EA-06

**R06 — PR timeline** · GitHub adapter · Requires: EA-05

Add explicit read-only refresh for a linked GitHub PR. Record repository ID, number, base/head revisions, created, closed, reopened and merged observations. Use existing publication receipts or a confirmed manual link.

- [ ] **Acceptance:** Close then reopen then merge a test PR; the receipt shows one PR with a final merge timestamp and distinct original head.
- [ ] **Boundary test:** A stale close cannot overwrite a confirmed merge; a local worktree merge alone never qualifies. Offline reads show last observation time.
- **Recovery:** Disable refresh and retain dated observations.

## EA-07

**R07 — Finding references** · Chimera contracts · Requires: EA-06

Attach existing local review references to a receipt by reviewed revision, origin, finding ID, severity and evidence state. Use an adapter rather than changing review execution.

- [ ] **Acceptance:** Two reports referencing the same finding on the same head produce one issue with both evidence references.
- [ ] **Boundary test:** Unmatched reports are listed separately. A dismissed item or missing rerun is never a verified fix.
- **Recovery:** Hide the finding section; keep review journals intact.

## EA-08

**R08 — Rebuildable local history** · Chronicle storage · Requires: EA-07

Offer a project-local history query with filters for time and disposition. Rebuild derived rows from retained evidence into a separate generation and switch only after validation.

- [ ] **Acceptance:** Compare incremental and rebuilt results for shuffled duplicates and failed runs; totals and identities match.
- [ ] **Boundary test:** Interrupt a rebuild while reading history; readers see the previous complete generation, not a partial replacement.
- **Recovery:** Select the previous compatible generation or rebuild from permitted sources.

## EA-09

**R09 — Retention and sharing preview** · Privacy / persistence · Requires: EA-08

Add a local field preview, configurable retention and confirmed expiry for derived records. Explain source retention separately. Persist exclusion boundaries so rebuilding cannot restore removed rows. No upload.

- [ ] **Acceptance:** Preview enumerates allowed metadata only; confirmed expiry removes just the selected scope and survives restart and rebuild.
- [ ] **Boundary test:** Cancel leaves all records unchanged; another project and original session storage are untouched.
- **Recovery:** Stop expiry scheduling and keep exclusions; never promise recovery of erased data.

## EA-10

**R10 — Receipt reconciliation** · QA / CLI · Requires: EA-09

Ship a read-only consistency check that explains incomplete lineage, duplicate charge risks and unmatched PR evidence. Include a deterministic fixture covering request through human merge.

- [ ] **Acceptance:** Replay a leader, specialist, failed check, repair and merge twice. One merged PR and one charge per attempt survive restart.
- [ ] **Boundary test:** Remove the merge observation and disconnect HQ: the result becomes incomplete, never inferred success.
- **Recovery:** Disable reconciliation output; history remains queryable.
