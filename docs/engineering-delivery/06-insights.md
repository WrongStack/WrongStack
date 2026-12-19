# HQ Engineering Insights

[Roadmap](ROADMAP.md) · [Release queue](NEXT-DEVELOPMENTS.md) · [Agent and release rules](HANDOFF.md)

Add evidence-backed reports to [HQ](../hq.md), not a parallel dashboard. Inspect [rolling budget rules](../../packages/hq/src/alert-budgets.ts), [Chronicle schema](../../packages/chronicle/src/metrics-schema.ts) and [HQ sections](../../packages/hq-next/src/lib/sections.ts). Project and machine telemetry alone cannot identify people.

**Boundary.** Reports are advisory. Show period, cohort, freshness, currency, evidence coverage and unknown values. Scope on the server before aggregation. No productivity rankings, automated budget changes or claims of causation.

Each heading is one proposed version. Dependencies are minimum technical prerequisites; release order follows the queue. The named specialty is a suggested role, not an assignment.

## HQ-01

**R41 — Opt-in data coverage** · HQ protocol / privacy · Requires: EA-10

Add an authorized metadata-only feed and coverage screen by project, source version, last sync and excluded rows. Use stable event identities across clients. Support revocation and expiry propagation.

- [ ] **Acceptance:** Replay from two clients and reconnect: one underlying event counts once. HQ offline does not block local work.
- [ ] **Boundary test:** A legacy client appears unsupported, not inactive. Revoked access removes cached views and prevents fresh queries.
- **Recovery:** Stop export, expire authorized copies under policy and retain local function.

## HQ-02

**R42 — Membership and adoption** · Identity / reporting · Requires: HQ-01, EA-02

Map verified actors to effective-dated teams. Show distinct human initiators of qualifying agent runs by day, week and month versus eligible members. Keep service accounts separate.

- [ ] **Acceptance:** One developer using two machines counts once. A team transfer preserves historical assignment.
- [ ] **Boundary test:** Missing roster means unavailable adoption rate, not zero. Unauthorized viewers cannot retrieve individual data.
- **Recovery:** Hide person-level reporting and keep project coverage.

## HQ-03

**R43 — Model usage and spend** · Accounting / UI · Requires: HQ-02, EA-04

Break down attempts, tokens, cache usage, retries and cost by team, repository, developer where allowed, provider and model. Expose price basis and unassigned spend. Compare like periods.

- [ ] **Acceptance:** The EA-04 fixture reconciles to the local receipt after duplicate delivery and filter changes.
- [ ] **Boundary test:** Mixed currencies remain separate; unknown and subscription usage never appear as free API calls.
- **Recovery:** Return to existing operational trends without altering source usage.

## HQ-04

**R44 — Engineering impact** · Delivery analytics · Requires: HQ-03, EA-06

Show concluded PR merge rate, median elapsed time and direct versus effective cost per merge by team and repository. Separate authored, assisted, review-only and unknown contribution.

- [ ] **Acceptance:** Use the cohort example below. Drill through to the underlying PRs and reconcile allocated costs without duplicating shared work.
- [ ] **Boundary test:** Open or reopened PRs do not inflate concluded counts. No merges means no cost ratio; missing dates reduce coverage.
- **Recovery:** Disable the outcome panel; retain source observations for recalculation.

## HQ-05

**R45 — Review outcomes** · Review analytics · Requires: HQ-01, CR-06

Show reviewed versus eligible merged PRs, unique issues, verified fixes, high-priority subset, exceptions and unresolved or unverified outcomes. Include a review coverage filter.

- [ ] **Acceptance:** Two occurrences of one high-priority finding plus one dismissed low-priority issue yield two findings. Verify the first: one overall fix and one of one high-priority fixes.
- [ ] **Boundary test:** A missing final review is a coverage gap. No eligible reviews does not imply perfect quality.
- **Recovery:** Hide derived rates and keep per-PR snapshots.

## HQ-06

**R46 — Budget pacing** · Budget operations · Requires: HQ-03

Add separately configured monthly allocations, period boundaries and near-limit notices for authorized users and teams. Preserve fleet, project and machine rolling alerts. Show consumption and remaining allowance.

- [ ] **Acceptance:** A synthetic $90 of $100 triggers one configured 90% notice; reprocessing the same amount sends none. A new period resets it.
- [ ] **Boundary test:** Disabled budgets remain off. Incomplete pricing marks totals partial and cannot trigger an automatic limit change.
- **Recovery:** Disable monthly notices without changing rolling alerts.

## HQ-07

**R47 — Budget Advisor** · Decision support · Requires: HQ-06, HQ-04, HQ-05

Forecast period-end spend using completed days, show assumptions and sample size, and distinguish repeated limit interruptions from retry waste. Offer a reviewable allocation scenario, never a grant.

- [ ] **Acceptance:** Known spend of $50 over ten complete days projects $150 over thirty at a steady rate. High retry share prompts investigation before an increase.
- [ ] **Boundary test:** Insufficient history, missing coverage or a changed allocation suppresses unsupported recommendations. No settings are written.
- **Recovery:** Hide forecasts and retain observed spending only.

## Cohort example

Use one UTC creation window and an explicit observation cutoff. Synthetic PRs A and B merged after 4 and 8 hours, C closed without merging and D remains open. Merge rate is 2/3, not 2/4. Median time is 6 hours. With known attributed costs of $4, $6, $2 and $3, direct spend per merge is ($4 + $6) / 2 = $5. Effective spend per merge is $15 / 2 = $7.50 including open and abandoned work in that cohort. Show open count and cutoff because this figure can change.

Count each charge once. For many-to-many links require an explicit allocation summing to the original amount or show the charge separately as unallocated. Keep spend by usage date separate from PR cohorts. Use verified fixes divided by unique flagged findings on reviewed merged heads, repeat for high priority, and display dismissals and unknowns alongside the rate.
