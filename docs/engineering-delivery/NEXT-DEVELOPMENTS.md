# Next developments: release queue

[Roadmap](ROADMAP.md) · [Agent handoff](HANDOFF.md)

**Current package: EA-01.** M0 is a planning checkpoint, not a binary release. Each row represents one independently tested product version, not a commit or a promise of a specific SemVer number.

## M0 — before coding

[Source inventory, workflow trace and EA-01 issue brief](M0-DISCOVERY.md) — independent cold read and maintainer implementation approval recorded.

1. A discovery agent traces one existing task through session storage, Chronicle, automation publication, CI follow-up and GitHub observations. Return a table of producers, IDs, persisted fields, missing joins and current tests against a named revision. Do not collect real prompts or credentials.
2. A maintainer confirms the first diagnostic surface, local-only defaults, privacy boundary and release owner. Record any required decisions through the normal review process. Resolve disagreements before changing the affected boundary.
3. An independent reader uses only the roadmap and EA-01 card to restate the intended result, the risk of false attribution and the no-write test. Attach their review and a synthetic fixture specification to the tracking issue.
4. Check for already shipped equivalents. If present, document evidence and re-scope the proposed delta before assigning it. No empty releases.

**Gate:** M0 closed for EA-01 only. The local issue brief records the scope and baseline. Distribution still requires separate authorization.

## Ordered packages

The coordinator alone maintains these rows. Use the tracking issue for detailed evidence and blockers. A dash means not assigned or not yet recorded. The version column records an actual verified tag only.

| Slot | Package and outcome | Requires | State | Owner | Issue / PR | Version |
|---|---|---|---|---|---|---|
| R01 | [EA-01](01-attribution.md#ea-01) Existing evidence report | M0 | Review | CLI / Chronicle | [EA-01 brief](M0-DISCOVERY.md#ea-01-issue-brief) | — |
| R02 | [EA-02](01-attribution.md#ea-02) Identity inspection | EA-01 | Planned | — | — | — |
| R03 | [EA-03](01-attribution.md#ea-03) Work and run lineage | EA-02 | Planned | — | — | — |
| R04 | [EA-04](01-attribution.md#ea-04) Cost breakdown | EA-03 | Planned | — | — | — |
| R05 | [EA-05](01-attribution.md#ea-05) Local delivery receipt | EA-03, EA-04 | Planned | — | — | — |
| R06 | [EA-06](01-attribution.md#ea-06) PR timeline | EA-05 | Planned | — | — | — |
| R07 | [EA-07](01-attribution.md#ea-07) Finding references | EA-06 | Planned | — | — | — |
| R08 | [EA-08](01-attribution.md#ea-08) Rebuildable local history | EA-07 | Planned | — | — | — |
| R09 | [EA-09](01-attribution.md#ea-09) Retention and sharing preview | EA-08 | Planned | — | — | — |
| R10 | [EA-10](01-attribution.md#ea-10) Receipt reconciliation | EA-09 | Planned | — | — | — |
| R11 | [CR-01](02-chimera.md#cr-01) Read-only PR review | EA-07 | Planned | — | — | — |
| R12 | [CR-02](02-chimera.md#cr-02) Finding continuity | CR-01 | Planned | — | — | — |
| R13 | [CR-03](02-chimera.md#cr-03) Repository review subscriptions | CR-02 | Planned | — | — | — |
| R14 | [CR-04](02-chimera.md#cr-04) GitHub review summary | CR-03 | Planned | — | — | — |
| R15 | [CR-05](02-chimera.md#cr-05) Required check coverage | CR-04 | Planned | — | — | — |
| R16 | [CR-06](02-chimera.md#cr-06) Review outcome at merge | CR-05, EA-10 | Planned | — | — | — |
| R17 | [PC-01](03-companion.md#pc-01) Watch owned PRs | EA-06 | Planned | — | — | — |
| R18 | [PC-02](03-companion.md#pc-02) Repair eligibility inbox | PC-01, CR-02 | Planned | — | — | — |
| R19 | [PC-03](03-companion.md#pc-03) Verified CI candidate | PC-02 | Planned | — | — | — |
| R20 | [PC-04](03-companion.md#pc-04) Approved same-PR update | PC-03 | Planned | — | — | — |
| R21 | [PC-05](03-companion.md#pc-05) Developer PR enrollment | PC-04 | Planned | — | — | — |
| R22 | [PC-06](03-companion.md#pc-06) Reviewer-requested repair | PC-05, CR-06 | Planned | — | — | — |
| R23 | [PC-07](03-companion.md#pc-07) Bounded automatic preparation | PC-06 | Planned | — | — | — |
| R24 | [PC-08](03-companion.md#pc-08) Policy-bound publication | PC-07 | Planned | — | — | — |
| R25 | [AS-01](04-studio.md#as-01) Worker and job inspector | EA-03 | Planned | — | — | — |
| R26 | [AS-02](04-studio.md#as-02) Interval job editor | AS-01 | Planned | — | — | — |
| R27 | [AS-03](04-studio.md#as-03) Event rule builder | AS-02, CR-03 | Planned | — | — | — |
| R28 | [AS-04](04-studio.md#as-04) Calendar schedules | AS-02 | Planned | — | — | — |
| R29 | [AS-05](04-studio.md#as-05) Run controls and limits | AS-03, AS-04 | Planned | — | — | — |
| R30 | [AS-06](04-studio.md#as-06) Reviewed template gallery | AS-05, PC-03 | Planned | — | — | — |
| R31 | [AS-07](04-studio.md#as-07) Persistent worker operations | AS-05 | Planned | — | — | — |
| R32 | [WL-01](05-library.md#wl-01) Read-only catalog | M0 | Planned | — | — | — |
| R33 | [WL-02](05-library.md#wl-02) Reviewed publication | WL-01 | Planned | — | — | — |
| R34 | [WL-03](05-library.md#wl-03) Revocation and update notices | WL-02 | Planned | — | — | — |
| R35 | [WL-04](05-library.md#wl-04) Skill installation and pins | WL-03 | Planned | — | — | — |
| R36 | [WL-05](05-library.md#wl-05) Coding standards packs | WL-04 | Planned | — | — | — |
| R37 | [WL-06](05-library.md#wl-06) MCP definitions | WL-03 | Planned | — | — | — |
| R38 | [WL-07](05-library.md#wl-07) Specialist and prompt packs | WL-04 | Planned | — | — | — |
| R39 | [WL-08](05-library.md#wl-08) Workflow distribution | WL-03, AS-06 | Planned | — | — | — |
| R40 | [WL-09](05-library.md#wl-09) Team assignments | WL-05, WL-06, WL-07, WL-08, EA-02 | Planned | — | — | — |
| R41 | [HQ-01](06-insights.md#hq-01) Opt-in data coverage | EA-10 | Planned | — | — | — |
| R42 | [HQ-02](06-insights.md#hq-02) Membership and adoption | HQ-01, EA-02 | Planned | — | — | — |
| R43 | [HQ-03](06-insights.md#hq-03) Model usage and spend | HQ-02, EA-04 | Planned | — | — | — |
| R44 | [HQ-04](06-insights.md#hq-04) Engineering impact | HQ-03, EA-06 | Planned | — | — | — |
| R45 | [HQ-05](06-insights.md#hq-05) Review outcomes | HQ-01, CR-06 | Planned | — | — | — |
| R46 | [HQ-06](06-insights.md#hq-06) Budget pacing | HQ-03 | Planned | — | — | — |
| R47 | [HQ-07](06-insights.md#hq-07) Budget Advisor | HQ-06, HQ-04, HQ-05 | Planned | — | — | — |
