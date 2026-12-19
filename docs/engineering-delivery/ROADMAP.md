# WrongStack engineering delivery roadmap

**Proposed sequence · 2026-12-18 · Planning only.** Maintainer decision before coding: confirm the [M0 discovery checkpoint and release queue](NEXT-DEVELOPMENTS.md). Start with a read-only local evidence report, not a dashboard. If we cannot distinguish missing evidence from zero activity, every downstream cost and outcome metric is suspect.

**One work package → one reviewed change → one published WrongStack version.** There are 47 proposed releases. R01–R47 are ordering labels, not reserved versions or dates. Each release must work without any later release. The [handoff guide](HANDOFF.md) defines assignment, testing, release and recovery. No work package grants publication authority.

## Delivery sequence

| Order | Priority | Initiative | Exit demonstration using the released product |
|---|---|---|---|
| R01–R10 | P0 | [Engineering Attribution Foundation](01-attribution.md) | Explain a local task, child runs, costs, verification and observed PR outcome with HQ disconnected. |
| R11–R16 | P0 | [Chimera PR Review](02-chimera.md) | Update one review across commits and distinguish verified fixes from dismissals at merge. |
| R17–R24 | P0 | [PR Companion](03-companion.md) | Follow failed CI to a verified same-PR update; stop safely if the head or authority changes. R24 is conditional. |
| R25–R31 | P1 | [Automation Studio](04-studio.md) | Configure an event or schedule, inspect a run and recover from an offline worker. |
| R32–R40 | P1 | [WrongStack Library](05-library.md) | Publish, assign, pin and revoke reviewed material without implicitly enabling executable content. |
| R41–R47 | P1 | [HQ Engineering Insights](06-insights.md) | Reconcile team spend, merge outcomes, review fixes and monthly budget advice with permitted local evidence. |

P0 connects delivery to its evidence. P1 makes proven operations reusable and measurable across teams. This order prioritizes one complete workflow over six parallel feature branches. It costs more release cycles but makes regressions easier to isolate. A separate central analytics service would simplify some queries but require early data transfer and another operational dependency. Keep the existing local tools usable independently.

## First three releases

1. **[EA-01](01-attribution.md#ea-01): What evidence exists?** Inspect a selected session without side effects. An old installation is a supported case, not a migration request.
2. **[EA-02](01-attribution.md#ea-02): Whose work is it?** Distinguish project, repository, operator and team. Show the source of each binding. Do not silently link identities.
3. **[EA-03](01-attribution.md#ea-03): Which work belongs together?** Trace one request across execution boundaries and restarts. Stop before calculating spend.

After each release, demonstrate the new behavior on the published binary before assigning the next implementation. Revisit estimates only after reading the current source for that package.

## Shared evidence and ownership

These are proposed semantics, not a new database schema. Prefer existing identifiers and owner APIs. Add only fields required by the current package. Preserve the [architecture boundaries](../architecture.md).

| Question | Authority to consult | Never infer from |
|---|---|---|
| Who initiated work? | Trusted actor binding, organization and effective membership | Hostname, role name, prompt or commit email |
| What ran? | Session, Director and Automation run records with parent links | Number of UI events |
| What did it cost? | Unique provider attempts, usage basis, pricing revision and invoice evidence if available | Adding parent summaries to child charges |
| What passed? | Independent check result and exact tested tree | Agent completion or workflow status |
| What merged? | GitHub repository ID, PR number and confirmed merge observation | Branch deletion, closed state or worktree integration |
| What was fixed? | Chimera finding history and verification against the relevant revision | Silence, dismissed comments or successful publication |
| Who may see it? | Source consent, server authorization, retention and scope | A dashboard filter alone |

For durable observations distinguish source identity, event identity, schema revision, occurrence time and observation time. A replay must not repeat a side effect. Keep unknown values explicit. A projection is a rebuildable view, not permission to copy private journals, prompts, diffs or SAGE memories. Preserve Goal ownership, Core layering and existing worktree verification. Kanban Companion may recommend work, never launch it.

## Decisions to take to review

These are ADR candidates, not accepted changes. The named role proposes the options and asks the maintainer to review in `/adr` before the affected implementation. If an accepted decision conflicts, obtain a reviewed replacement or scoped exception first.

| Before | Owner | Question, proposed default and reason to reconsider |
|---|---|---|
| EA-02 / EA-03 | Identity and runtime maintainers | Reuse canonical IDs with optional trusted bindings rather than require an account. Revisit if cross-host collisions cannot be reconciled. |
| EA-08 | Chronicle maintainer | Derive local views from permitted evidence instead of introducing a second event store. Reconsider if replay cannot preserve retention or history boundaries. |
| CR-03 | Integration maintainer | Prefer existing signed intake over a mandatory hosted GitHub App. Revisit for multi-repository installation or delivery gaps. |
| PC-08 | Governance maintainer | Keep explicit publication as the default. Consider narrow advance authorization only if revocation and every required confirmation can be preserved. Otherwise defer this slot. |
| WL-02 | Library maintainer | Prefer immutable Git-backed approvals over a hosted registry. Decide who may approve and revoke before exposing installation. |
| HQ-01 | Privacy and HQ maintainers | Decide retention, consent withdrawal and minimum group visibility before any cross-project feed. Revisit the Loom journal separation ADR before wider reporting; exclude scoped journals unless explicitly permitted. |

## End-to-end evidence trail

Use synthetic identifiers throughout: work W1, leader L1, specialist S1, draft PR 12, heads A and B. At EA-10, replay existing manual automation evidence through a merge observation. At CR-06, attach an issue at A and verify its disposition at B. At PC-04, exercise candidate verification and approved update before a simulated human merge. At AS-06, reproduce the trigger from an inert template after explicit authorization. At WL-08, show that distributing the template grants no trust. At HQ-05, reconcile the same work, unique charges and finding counts across two clients.

Also run the counterexample: the head changes during approval and the PR closes without merging. Preserve spent effort, invalidate publication, and report neither a verified fix nor a merge. Use fixtures by default; live actions require a separately authorized test environment.
