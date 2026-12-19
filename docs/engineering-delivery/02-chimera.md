# Chimera PR Review

[Roadmap](ROADMAP.md) · [Release queue](NEXT-DEVELOPMENTS.md) · [Agent and release rules](HANDOFF.md)

Give a reviewer one evolving report per pull request. Inspect [finding types](../../packages/builtin-plugins/src/review-finding-types.ts), [follow-up handling](../../packages/builtin-plugins/src/review-followup-briefing.ts) and [GitHub event intake](../../packages/runtime/src/automation/github.ts).

**Boundary.** Chimera owns correctness findings. GitHub owns PR state. Results from approved external checks are evidence, not proof of overall safety. No branch writes, repair jobs or merge decisions.

Each heading is one proposed version. Dependencies are minimum technical prerequisites; release order follows the queue. The named specialty is a suggested role, not an assignment.

## CR-01

**R11 — Read-only PR review** · Reviewer / GitHub · Requires: EA-07

Allow an explicit review of a selected base and head. Present a local report of correctness issues with location, evidence, confidence, suggested correction and reviewed scope. Attach the review run to the receipt.

- [ ] **Acceptance:** A fixture with a changed boundary condition yields an evidence-linked finding against the selected revision; the host checkout is unchanged.
- [ ] **Boundary test:** Truncated diffs or unavailable models show incomplete coverage, never a clean verdict. No GitHub writes.
- **Recovery:** Return to local diff review.

## CR-02

**R12 — Finding continuity** · Review lifecycle · Requires: CR-01

Track occurrences under a stable PR-scoped finding ID. Match by rule, context and location with explicit uncertainty. Support acknowledgment, dismissal with reason, proposed fix, verified fix and reopening.

- [ ] **Acceptance:** Move affected lines and rerun: one finding retains its history. Independent proof on the new revision changes it to verified.
- [ ] **Boundary test:** Two similar issues stay distinct. A missing comment or ambiguous match cannot close an issue.
- **Recovery:** Show dated per-head reports without collapsing uncertain matches.

## CR-03

**R13 — Repository review subscriptions** · Automation intake · Requires: CR-02

Let an operator opt a repository into local reviews on open, reopen and head updates. Record eligibility, draft rules, review budget and skip reasons. Deduplicate deliveries by repository, PR, head and policy revision.

- [ ] **Acceptance:** Replay signed events around a restart. Only one review runs for the eligible head and older results are labeled superseded.
- [ ] **Boundary test:** Disabled repositories, invalid deliveries and exhausted budgets create no model call. No automatic posting.
- **Recovery:** Disable subscriptions, cancel pending jobs and preserve manual review.

## CR-04

**R14 — GitHub review summary** · GitHub publishing · Requires: CR-03

Offer separately authorized report posting. Update one identifiable WrongStack summary with revision, coverage, new and unresolved issues. Recheck the live head before posting; keep full evidence local.

- [ ] **Acceptance:** Publish twice after a lost response and observe one summary. A new review updates only that summary.
- [ ] **Boundary test:** On a changed head or denied write, retain the local report and explain the skip; never edit a human comment.
- **Recovery:** Turn posting off; do not delete remote history.

## CR-05

**R15 — Required check coverage** · Checks integration · Requires: CR-04

Show approved external quality and security check outcomes for every enrolled PR head. Distinguish pending, passed, findings, missing, exception and stale. Link provider remediation guidance and record exception owner and expiry.

- [ ] **Acceptance:** A required report for the current revision links to the provider result; a later commit resets coverage until fresh results arrive.
- [ ] **Boundary test:** An expired exception or unavailable provider cannot display passed. Keep sensitive details out of public summaries.
- **Recovery:** Remove the integration view and retain provider links locally.

## CR-06

**R16 — Review outcome at merge** · Review reporting · Requires: CR-05, EA-10

Freeze the last supported finding dispositions at the actual merge time and reviewed head. Show high-priority counts, unresolved and unverified items in the receipt. Record later corrections separately.

- [ ] **Acceptance:** A PR with one verified fix and one dismissal has two findings but only one verified fix. A late review does not change the original snapshot.
- [ ] **Boundary test:** If the merged head was not reviewed, report a coverage gap even when the previous head passed.
- **Recovery:** Use the dated review history; preserve merge snapshots.
