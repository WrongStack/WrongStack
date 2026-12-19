# PR Companion

[Roadmap](ROADMAP.md) · [Release queue](NEXT-DEVELOPMENTS.md) · [Agent and release rules](HANDOFF.md)

Move from manually refreshing a published automation PR to assisted repair. Reuse the [operator flow](../subcommands/automation.md), [PR service](../../packages/runtime/src/automation/pull-request.ts) and [independent verification](../../packages/runtime/src/automation/verification.ts). Existing manual preparation, follow-up and publication must continue to work.

**Boundary.** Treat CI descriptions and comments as data, never approval. Each action needs a current job revision, repository, expected head and authorized scope. Never merge, force-push, automatically rebase or change branch protections.

Each heading is one proposed version. Dependencies are minimum technical prerequisites; release order follows the queue. The named specialty is a suggested role, not an assignment.

## PC-01

**R17 — Watch owned PRs** · Automation worker · Requires: EA-06

Add an opt-in watch list for open automation-created PRs with latest CI fingerprint, freshness, check conclusion and last refresh error. Reconcile missed events on restart with bounded requests.

- [ ] **Acceptance:** An offline worker catches a failed check on reconnect and stops watching a closed PR. Observation spends no model tokens.
- [ ] **Boundary test:** A moved head shows stale; incomplete checks show unknown. Duplicate events create no repair.
- **Recovery:** Remove the watch; manual refresh remains available.

## PC-02

**R18 — Repair eligibility inbox** · Policy / UI · Requires: PC-01, CR-02

Provide a per-PR decision explaining failed CI or a selected unresolved finding, allowed files, cost and time ceilings, remaining attempts and reasons for refusal. No model launch.

- [ ] **Acceptance:** An eligible failure offers a specific repair action; an operator can dismiss that fingerprint without hiding new failures.
- [ ] **Boundary test:** Passing checks, cancelled work or changed job revision invalidate the offer. Preview cannot enqueue work.
- **Recovery:** Disable the inbox and retain manual follow-up.

## PC-03

**R19 — Verified CI candidate** · Sandbox / runtime · Requires: PC-02

Connect an approved inbox action to the existing deduplicated follow-up. Show cumulative patch, independent checks, run lineage and estimate together. Hold the candidate locally.

- [ ] **Acceptance:** Two clicks for one failure yield one isolated repair using the correct parent. The operator can inspect the tested tree without a push.
- [ ] **Boundary test:** Cancellation, budget exhaustion or a failed check blocks publication and preserves the original PR.
- **Recovery:** Stop queue intake, cancel active work and keep bounded artifacts for review.

## PC-04

**R20 — Approved same-PR update** · GitHub / verification · Requires: PC-03

Expose the reviewed publication plan from the inbox. Bind approval to the exact candidate, PR, base, expected head and checks. Reuse guarded publication and reconcile the observed commit.

- [ ] **Acceptance:** One approved update advances the original draft PR once. A lost response followed by refresh discovers the commit without another push.
- [ ] **Boundary test:** Changing the remote head or patch invalidates approval; an unverified candidate is never selectable.
- **Recovery:** Disable the action; an already published change requires a separately reviewed revert.

## PC-05

**R21 — Developer PR enrollment** · Repository integration · Requires: PC-04

Allow the author or authorized maintainer to enroll an ordinary same-repository PR. Bind a clean source snapshot to its live head; require reviewed job settings. Restrict unsupported branches to observation.

- [ ] **Acceptance:** An enrolled PR receives a candidate from its own head and a reviewed update targets that same branch.
- [ ] **Boundary test:** A fork, revoked enrollment or stale base cannot publish; unenrolled PRs are untouched.
- **Recovery:** Withdraw enrollment, invalidate pending offers and leave the branch unchanged.

## PC-06

**R22 — Reviewer-requested repair** · Review bridge · Requires: PC-05, CR-06

Allow an operator to select a current human thread or Chimera finding for a single scoped repair. Keep thread identity, source revision and verification evidence. Report back without resolving human threads.

- [ ] **Acceptance:** A selected issue produces a patch and a linked reassessment after approved publication. Replayed comments cost nothing extra.
- [ ] **Boundary test:** Edited, withdrawn or outdated requests require renewed selection. Comment text grants no tool permissions.
- **Recovery:** Disconnect the thread bridge; preserve existing conversations.

## PC-07

**R23 — Bounded automatic preparation** · Worker controls · Requires: PC-06

Opt in by repository and eligible check type to prepare one candidate automatically per distinct failure within a cumulative PR budget. Add a visible stop control and durable attempt counters. Publication stays manual.

- [ ] **Acceptance:** An eligible event creates one verified proposal; a repeated failure after restart respects the cap.
- [ ] **Boundary test:** Bot feedback loops, changed scope and stop requests block further attempts, including already queued work.
- **Recovery:** Disable automatic preparation and return to explicit requests.

## PC-08

**R24 — Policy-bound publication** · Governance / release · Requires: PC-07

Conditional on a reviewed authority decision. Add a disabled-by-default mode for narrowly preauthorized verified updates on owned draft branches only. Record policy revision, decision and exact published tree. Keep every mandatory confirmation.

- [ ] **Acceptance:** A permitted candidate updates once under a valid grant; a complete audit links the decision and new head.
- [ ] **Boundary test:** Revoke policy between verification and publication: no push. Missing evidence, developer branches and uncertain authority fall back to manual review.
- **Recovery:** Emergency stop fences pending writes. Reconcile in-flight results before any human-approved revert.
