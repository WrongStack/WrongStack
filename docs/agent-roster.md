# Agent roster: who should take this task?

Choose by the result you need. These groups describe work, not dispatch phases or permissions. For example, to fix a failing checkout, ask `debugger` for a reproduction and patch, `payments` for a reconciliation rule if needed, and `verifier` for independent evidence.

For exact definitions, start with the [catalog](../packages/agent-catalog/src/index.ts). Each phase entry pairs a role ID and tool list with a budget, summary and routing keywords. Compare the [role prompt](../packages/agent-catalog/instructions/agents/) named after the ID with its [skill assignments](../packages/agent-catalog/src/role-skills.ts) and [tool presets](../packages/agent-catalog/src/types.ts). The [fleet](../packages/coordination/src/fleet.ts) adds standalone roles and a separate ACP roster. A brief is not permission to act.

## Automatic selection and explicit profiles

The permanent catalog is `explore`, `research`, `planner`, `architect`, `critic`, `refactor-planner`, `executor`, `debugger`, `test`, `document`, `verifier`, `reviewer`, `code-reviewer`, `security-reviewer`, `bug-hunter`, `e2e`, `browser`, `git`, `devops` and `memory-curator`. Project roles can supplement this set.

For the other 50 specialists and nine redesigned profiles, set `role` explicitly in `delegate` or `spawn_subagent` (for example `role: 'database'`). The full registry remains available for lookup, routing overrides and saved identities. These are separate workers, not skill aliases. The fleet host loads their [required methods](../packages/agent-catalog/src/specialist-profiles.ts) in full before optional skills. A missing loader, shadowing a required bundled skill, incompatible tools, empty content or insufficient skill budget blocks the run. This guarantees delivery, not model compliance.

The nine redesigned profiles remain explicit: `android` and `ios` report platform checks; `vision` needs a visible reference; `accessibility` is a static review; `context` advises the host; `prompt-evaluator` and `benchmark-engineer` design checks and interpret supplied runs; `sysadmin` requires a confirmed target and authorization for changes; `security-scanner` interprets supplied reports.

## Discovery and planning

- `explore` — Map entry points and trace a feature across modules without edits.
- `search` — Return ranked definitions, references or duplicates for a specific query.
- `research` — Compare technical approaches with evidence and trade-offs.
- `investigator` — Answer nontechnical questions with dated sources.
- `analyst` — Turn ambiguity into acceptance criteria and open questions.
- `planner` — Order tasks by dependency and identify checkpoints.
- `architect` — Specify component boundaries, data ownership and interface decisions.
- `critic` — Challenge a proposed design before implementation; rank gaps and remedies.
- `refactor-planner` — Map dependencies, risk and rollback before restructuring code.

## Implementation and platforms

- `executor` — Implement a scoped change and report checks.
- `refactor` — Move or split code while preserving behavior.
- `simplifier` — Remove unnecessary complexity rather than reorganizing it.
- `migration` — Upgrade a framework or language across affected call sites.
- `vision` — Translate a supplied visual reference into accessible UI code.
- `debugger` — Reproduce a failure, fix its cause and add regression coverage.
- `tracer` — Observe runtime ordering, values or timing; remove temporary probes.
- `android` — Handle Kotlin, Compose and Android lifecycle or delivery issues.
- `ios` — Handle Swift, Apple UI frameworks and platform delivery requirements.
- `desktop` — Handle native integration, IPC and packaging for Electron or Tauri.
- `realtime` — Manage live connections, heartbeats, reconnects and backpressure.
- `distributed-systems` — Specify cross-service consistency, recovery and tests. Hand off edits: the role has test access but no file editor.
- `concurrency` — Resolve shared-state races and worker lifecycle problems within a runtime.
- `platform-engineer` — Improve build graphs, workspace tooling and developer workflows.
- `resilience-engineer` — Implement bounded retries, timeouts and degradation behavior.
- `privacy-engineer` — Implement minimization, consent, retention and deletion rules.

## Verification and review

- `verifier` — Independently run checks and return exact failures to the implementer.
- `test` — Write unit and integration coverage for expected and edge cases.
- `e2e` — Exercise a complete user journey across system boundaries.
- `browser` — Interact with a page and return observed data or screenshots.
- `performance` — Profile a bottleneck and compare before and after measurements.
- `chaos-engineer` — Define a controlled reliability experiment, limits and steady state.
- `chaos` — Check recovery behavior under controlled faults and report gaps.
- `bug-hunter` — Rank source-level correctness findings with locations; use debugger for repairs.
- `audit-log` — Explain session failures, tool anomalies or cost trends from journal events.
- `reviewer` — Independently assess another agent’s output and evidence.
- `code-reviewer` — Review a concrete diff for correctness and conventions.
- `accessibility` — Map UI barriers to WCAG criteria and corrective actions.
- `threat-modeler` — Document trust boundaries and protection requirements at design time.
- `secure-coding-coach` — Explain safer implementation patterns and defaults.
- `security-scanner` — Produce a structured defensive scanning report.
- `security-reviewer` — Review a change against security requirements and recommend remediation.
- `compliance` — Review license, privacy or regulatory obligations.
- `compliance-auditor` — Map controls to evidence and identify missing records.

## Product and data

- `database` — Design SQL schemas, tune queries and plan reversible migrations.
- `api` — Define and implement REST or GraphQL contracts and versioning.
- `auth` — Implement identity, sessions and access policies.
- `data` — Build repeatable transformations with quality checks and reconciliation.
- `frontend` — Implement responsive components, state and client data flows.
- `backend` — Implement service rules, transactions and persistence integration.
- `designer` — Specify flows, layouts and interaction states before UI implementation.
- `payments` — Protect ledger and refund invariants across retries and reconciliation.
- `messaging` — Handle broker delivery, retries and dead-letter queues.
- `search-relevance` — Evaluate and improve retrieval ranking, not locate a particular symbol.
- `storage` — Manage object uploads, integrity, lifecycle and replication.
- `ml-engineer` — Integrate inference, evaluation and model safeguards.
- `data-governance` — Define lineage, ownership, classification and data contracts.

## Knowledge and delivery

- `document` — Produce code-grounded guides, references and examples.
- `uml` — Express code relationships as editable diagram source.
- `i18n` — Implement translation catalogs, plurals, formatting and bidirectional layout.
- `prompt` — Draft or refine model instructions; use prompt-evaluator for independent measurement.
- `writer` — Draft or edit general prose for a specified audience.
- `translator` — Translate supplied content while preserving terminology and placeholders.
- `git` — Handle authorized repository operations and history questions.
- `release` — Derive version changes, changelogs and release notes from history.
- `devops` — Configure builds, deployments and rollback paths.
- `observability` — Instrument persistent metrics, logs, traces and alerts.
- `dependency` — Review package changes and manage targeted upgrades.
- `sysadmin` — Inspect machine state first; separate diagnosis from authorized changes.

## Agent and tooling work

- `skill-manage` — Maintain skill content and activation criteria.
- `self-improving` — Extract recurring lessons from execution history and propose changes.
- `context` — Manage the current conversation’s recall and token budget.
- `cost` — Estimate spend and compare savings from routing or trimming.
- `tech-stack` — Validate proposed technologies and versions, not perform a migration.
- `plugin-author` — Write plugin lifecycle code, manifest and harness. Hand off test and packaging commands because the role lacks shell access.
- `tool-author` — Define one tool’s input, permissions, capability and error contract.
- `prompt-evaluator` — Specify cases, rubrics and regressions for comparing prompts.
- `benchmark-engineer` — Define reproducible workloads and baselines before measuring performance.
- `memory-curator` — Reconcile durable SAGE entries, not the current conversation window.
- `fleet-coordinator` — Propose briefs and capacity, then reconcile available results. The leader dispatches; without results, return a synthesis plan.

## Standalone built-ins

- `generic` — Follow the project-specific identity for work without a matching catalog specialist.
- `shadow-agent` — Perform one fleet monitoring pass, not ongoing orchestration.
- `explore-companion` — Answer one narrow read-only question for the leader.
- `chaos-monkey` — Check whether tests detect controlled mutations, not infrastructure faults.

## Optional ACP integrations

These IDs select external agents rather than additional built-in specialties. Availability and tools depend on the configured client.

- `cline` — Cline for code navigation and changes.
- `gemini-cli` — Gemini CLI for coding tasks through Gemini.
- `copilot` — GitHub Copilot for explanation, refactoring or review.
- `openhands` — OpenHands for tool-assisted workspace tasks.
- `goose` — Goose for delegated coding tasks over ACP.
