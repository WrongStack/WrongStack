# WrongStack Library

[Roadmap](ROADMAP.md) · [Release queue](NEXT-DEVELOPMENTS.md) · [Agent and release rules](HANDOFF.md)

Distribute reviewed material through a private Git-backed catalog. Start from [skills](../skills.md), [MCP management](../../packages/mcp/src/manage.ts), [architecture decisions](../architecture-decisions.md) and [Loom](../loom.md). MCP means Model Context Protocol.

**Boundary.** Publishing a version permits discovery, not execution. Repository content cannot confer authority. Use explicit trusted sources, immutable revisions and independent approvals. No public marketplace or credentials in catalog entries.

Each heading is one proposed version. Dependencies are minimum technical prerequisites; release order follows the queue. The named specialty is a suggested role, not an assignment.

## WL-01

**R32 — Read-only catalog** · Catalog / CLI · Requires: M0

Browse a user-selected private catalog snapshot by type, owner, version, digest, compatibility and requested permissions. Separate unverified listings from approved releases. Cache source revision and freshness.

- [ ] **Acceptance:** Inspect a pinned sample catalog offline; a duplicate name in another namespace stays distinguishable.
- [ ] **Boundary test:** Reject unknown formats, path escapes and mismatched digests. Reading starts no MCP process or hook.
- **Recovery:** Disconnect the source; keep independent local assets available.

## WL-02

**R33 — Reviewed publication** · Governance · Requires: WL-01

Prepare a Git review proposal with manifest diff, owner, immutable content digest and release notes. Recognize publication only with independently verified approval for that exact revision. Record rejection reasons.

- [ ] **Acceptance:** A reviewed skill version becomes discoverable as approved; an update starts a new review. Previous versions remain identifiable.
- [ ] **Boundary test:** Self-declared approval, changed content or a moved version label cannot inherit trust.
- **Recovery:** Withdraw listing eligibility; preserve the publication audit.

## WL-03

**R34 — Revocation and update notices** · Lifecycle · Requires: WL-02

Show deprecated, superseded and revoked versions with affected local pins. Enforce revocation for managed activation; require current trusted status for new installs. Never silently upgrade.

- [ ] **Acceptance:** Revoke a cached version and refresh; new use is denied and the owner sees alternatives.
- [ ] **Boundary test:** Offline status is visibly stale and cannot authorize a new install. Existing unmanaged assets are not removed.
- **Recovery:** Restore eligibility only through a new reviewed decision, not an older cache.

## WL-04

**R35 — Skill installation and pins** · Skills integration · Requires: WL-03

Install one approved skill at a selected scope after previewing exact files and collisions. Record version and digest, expose update preview, restore a previous allowed pin and support removal.

- [ ] **Acceptance:** Install, explicitly upgrade and roll back a sample skill. Discovery loads the selected version and records each action.
- [ ] **Boundary test:** Concurrent local edits or interrupted staging preserve the original. Never overwrite foreign skill directories.
- **Recovery:** Disable the managed pin and restore the prior approved selection.

## WL-05

**R36 — Coding standards packs** · Standards / policy · Requires: WL-04

Offer scoped guidance bundles with source, precedence and conflict preview. Separate advisory text from binding rules; route proposed enforcement to the existing ADR review path.

- [ ] **Acceptance:** A project sees team conventions and can explain a conflict with local guidance.
- [ ] **Boundary test:** An unreviewed pack cannot override an accepted ADR, change permissions or schedule checks.
- **Recovery:** Detach the guidance pack; binding decisions remain governed separately.

## WL-06

**R37 — MCP definitions** · MCP integration · Requires: WL-03

Import a reviewed definition into trusted management as disabled. Show transport, destination, required secret references and permission changes. Keep enablement and tool authorization separate.

- [ ] **Acceptance:** Import a definition and confirm no connection until explicit enablement. An update previews new capabilities.
- [ ] **Boundary test:** Reject embedded credentials and unauthorized destinations; revocation blocks new managed starts.
- **Recovery:** Disable the entry through MCP management; preserve unrelated servers.

## WL-07

**R38 — Specialist and prompt packs** · Agent catalog · Requires: WL-04

Preview and import approved prompt text and project specialist profiles through existing loaders with explicit conflict resolution. Track origin and allowed tool requirements.

- [ ] **Acceptance:** An imported project specialist and prompt resolve by selected scope; the built-in roster stays unchanged.
- [ ] **Boundary test:** A reserved role or unavailable tool blocks activation without silently widening access.
- **Recovery:** Detach imported entries only if their local digest still matches.

## WL-08

**R39 — Workflow distribution** · Loom integration · Requires: WL-03, AS-06

List reviewed workflow revisions with effects, inputs and compatibility. Offer an explicit handoff to existing inspect and save paths. Studio references a pinned version, never a moving branch.

- [ ] **Acceptance:** A selected version opens inspection; a new release changes only the update notice.
- [ ] **Boundary test:** Catalog approval cannot grant Loom trust or launch a proposal. A revoked revision cannot be newly selected.
- **Recovery:** Remove the catalog reference and flag affected drafts for review.

## WL-09

**R40 — Team assignments** · Administration · Requires: WL-05, WL-06, WL-07, WL-08, EA-02

Assign a set of approved pins to a project, team or organization. Present an onboarding preview of inherited recommendations, conflicts, missing assets and installation history.

- [ ] **Acceptance:** A new team member sees only eligible items with owners and versions. Reassignment changes recommendations without silent installation.
- [ ] **Boundary test:** Unknown membership exposes no private items. Conflicting pins require resolution before adoption.
- **Recovery:** Withdraw the assignment, preserve explicit local choices and audit records.
