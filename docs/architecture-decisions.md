# Project architecture decisions

WrongStack keeps a persistent registry of Architecture Decision Records (ADRs) for
each project. Agents can propose a lasting choice and explain its alternatives;
only a user review activates the exact proposal revision. Acceptance records a
decision, not proof that the implementation follows it.

## Quick start

1. Run `/adr` to list records. Open `/adr show #3` using a number from **your** list.
2. Before accepting a proposal, inspect its scope, constraints and checks. Review the
   displayed revision in the panel or use the exact ID, revision, full hash and a
   reason with `/adr accept`. If the content changed, read the new revision first.
3. Run `/adr check #3` after acceptance, or `/adr check` for all accepted decisions.
   Use `/adr history #3` to see who reviewed each revision and `/adr revision #3 1`
   to inspect its original content. History is read-only.

| Result | What to do |
|---|---|
| `pass` | The declared assertions passed. Run behavioral tests for anything they do not cover. |
| `fail` | Inspect the named rule and target, fix the implementation and check again. |
| `blocked` | Resolve the permission, input, budget or concurrent review issue and rerun. |
| `not_configured` | No rules ran. Check the active records and provide manual evidence where needed. |

A mixed report can say `pass` and still list decisions requiring manual review.
Check `unchecked` in `/adr check-json` before interpreting a project-wide result.
See [what prevents completion](#what-prevents-an-implementation-from-being-marked-done).

## Review a decision

Open **ADRs** in the session workspace dock. The panel supports new proposals,
editing pending proposals, accepting or rejecting a displayed revision with a
reason, retiring accepted decisions, and downloading Markdown. Pending and
rejected proposals do not become instructions for agents.

The dock's ADR chip shows the number of proposals awaiting review even while the
panel is closed. Opening it lists pending proposals first. The dock and panel share
one small summary query per session/project: it refreshes every 15 seconds while
the browser tab is visible, on focus, and after a panel proposal or review. Hidden
chips do not poll unless the panel itself is open. Offline queries are not queued
for replay; an unavailable inbox displays `?` instead of a stale count.

An open panel refreshes its list when the registry changes, preserving an unfinished
proposal and the displayed review content. When the refreshed list detects a changed
displayed revision, review actions are disabled until **Open current revision** is
selected; the user then reviews the replacement content and enters a fresh reason.
Background updates never approve a proposal. The bounded `/adr summary-json`
response contains counts, project identity and a registry version digest, without decision text or additional model
tool schemas.

The same registry is available through portable slash commands in the TUI,
WebUI and desktop:

```text
/adr
/adr show <id>
/adr history <id>
/adr revision <id> <revision>
/adr accept <id> <revision> <contentHash> <reason>
/adr reject <id> <revision> <contentHash> <reason>
/adr deprecate <id> <revision> <contentHash> <reason>
/adr export <id>
/adr export-json <id>
/adr import <portable JSON>
/adr check [id]
```

Wherever a command takes `<id>`, the register number works too: `/adr show #3` (or
`/adr show 3`) opens the third decision recorded. Numbers follow the order decisions
were first recorded, never change and are never reused (the register deletes
nothing), but they belong to this machine's register: they label a decision and are
not stored, hashed or part of a review. Share and reference decisions by id.

Copy the revision and full content hash from `show`. A stale revision, a mismatched
hash, a missing reason, or an already resolved proposal is rejected. Permission
approval for an agent tool, a recommendation selected by a model, and user silence
are not ADR acceptance. `/adr export` returns Markdown; the panel downloads the
same representation for sharing in `docs/adr/`.

To keep the register in the repository, where pull requests can show and discuss it,
`/adr docs-preview [dir]` lists what would change and `/adr docs-write [dir]` writes
one Markdown file per reviewed decision (accepted, superseded, deprecated and
rejected; pending proposals are not decisions yet) plus a `README.md` index. The
default folder is `docs/adr`; the panel's **Write to docs** button shows the same
preview before writing. The export only goes from the register to the files:

- Each generated file starts with a `<!-- wrongstack-adr id=… -->` marker. Only files
  carrying it are updated; a hand-written file with the same name, or a hand-written
  `README.md`, is left alone and reported.
- Nothing is deleted. Generated files for decisions this register does not hold (a
  register on another machine, for example) are listed and kept.
- File names use the decision id (`adr-<8 hex>-<title>.md`), not the machine-local
  number. Output is deterministic, so writing an unchanged register changes nothing.
- The folder must be inside the project and may not be reached through a link; a path
  the permission policy denies to the write tool is skipped.
- Editing a generated file never changes a decision: review and replace decisions
  through `/adr` or the panel, then write the docs again.

Hand-written ADRs that predate the register can join it as proposals.
`/adr docs-import-preview [dir]` reads each Markdown file in the folder that was not
generated from the register (and is not its `README.md`) and shows the proposal it
would become; `/adr docs-import [dir]` creates them. The panel lists the same files
under **Hand-written ADRs in this folder**.

- Nothing is accepted. Each file becomes a pending proposal for a person to review,
  whatever status the file states; that status is only noted in the context.
- The title loses its `Architecture Decision Record — 001:` prefix. `## Context` and
  `## Decision` are required; alternatives (`Alternatives Considered`,
  `Options considered`, one item per `###` option), consequences (bullets, with
  `Positive`/`Negative` kept as a prefix), constraints (`Enforcement`) and the revisit
  trigger (`When to Re-evaluate`) fill the matching fields. Headings inside fenced code
  are ignored.
- Section names and the title prefix are matched in English only, as the ADR
  conventions in [docs/README.md](README.md#writing-an-adr) require. A file whose
  headings are in another language is skipped, and the reason names the headings that
  were found so it does not read as a missing section.
- Sections with no matching field stay only in the file and are listed. The decision,
  constraints and revisit trigger reach every model request once accepted, so they are
  shortened to fixed limits, each cut ending with a pointer to the file; the preview
  lists every shortened field. Edit the proposal before accepting it if needed.
- Each file is imported once: the import is recorded as the proposal's first proposer
  (`user:docs-import:<path>`), which later revisions do not change. Files over 256 KiB,
  beyond the first 64, or denied to the read tool are skipped.
- After acceptance, `docs-write` adds the generated file next to the hand-written one;
  the hand-written file is never changed or deleted.

Panel reviews also bind the response to the displayed project identity. A delayed
response cannot authorize a different project after switching workspaces. The
registry rejects records copied from another project's database; transfer decisions
as new proposals rather than copying approval authority.

## Proposals and replacements

The discoverable `architecture_decisions` tool supports `list`, `get`, `propose`
and `revise`. It has no accept, reject or deprecate action. It stays outside the
direct tool surface in token-saving modes and is available through tool discovery.
Its ordinary tool permission grants proposal/edit access, never review authority.

A proposal contains:

```json
{
  "title": "Keep provider implementations outside core",
  "context": "Core needs a stable provider-independent boundary.",
  "decision": "Define provider ports in contracts and implementations in providers.",
  "alternatives": ["Put implementations directly in core"],
  "consequences": ["Provider changes require an explicit contract"],
  "constraints": ["Core must not import provider implementations"],
  "scope": ["packages/core"],
  "revisitWhen": "The provider contract is replaced"
}
```

Scopes are project-relative file or directory paths, without wildcards or parent
traversal. Empty scope applies to the entire project. Independent decisions should
be separate records; content is bounded to 32,000 serialized characters.

`/adr propose <JSON>` provides the same proposal path to the user. To edit a pending
proposal, use the panel or `/adr revise <JSON>` with `id`, `revision`, `contentHash`
and `proposal`. Revisions preserve previous content in history and invalidate old
review requests. Accepted decision content cannot be edited.

To replace an accepted ADR, propose a new record with `supersedes` set to its id.
The old decision remains active until the replacement is accepted. Acceptance
atomically activates the new record and marks the old one superseded. If another
review has changed the predecessor, replacement acceptance fails without a partial
transition. Identical proposals converge on the existing record, including rejected
ones, so an agent cannot repeatedly reopen the same rejected proposal unchanged.

## Inspect history and propose a replacement

Open a decision and select **Revision history** to see saved revisions, newest
first, with their status, timestamp and recorded proposer or reviewer. Select a revision to inspect its
original content, checks, hash, proposal actor and review reason. These snapshots
are read-only and stay separate from the panel's current review target: viewing an
old accepted revision does not reactivate it or make it the subject of an approval.
**Reload history** fetches the latest revisions without modifying any record.

History loads on demand in pages of 50 summaries, with full content fetched only
for a selected revision. An immutable revision cursor keeps older pages stable
when another agent appends a revision. Project/decision identities are checked on
responses; delayed replies from a previous target are ignored. The same inspection
is available as `/adr history <id>` and `/adr revision <id> <revision>`. Structured
clients can use `history-json <id> [beforeRevision]` and `revision-json <id> <revision>`
through the portable ADR command. These inspection commands cannot review a record.

For an accepted decision, **Propose replacement** opens a new draft containing its
content, scope and checks, with the current id prefilled in **Replaces ADR id**.
Edit the draft and save the new proposal. The original decision remains active;
the replacement requires its own explicit acceptance and reason. Acceptance then
atomically activates the replacement and marks the predecessor superseded. If the
predecessor has changed since proposal creation, acceptance fails without a partial
transition. The original revisions remain inspectable after supersession.

## Transfer proposal content

Use **Download proposal JSON** to save a decision's content for version control or
another project. **Import proposal JSON** validates a selected file through the
engine and opens it as an editable draft. File selection does not write a record.
Review its paths and checks, select **Save proposal**, then separately accept the
local revision with a reason. A draft already open in the panel must be closed
before importing another file.

The portable versioned format is:

```json
{
  "format": "wrongstack-adr",
  "version": 1,
  "proposal": {
    "title": "Keep adapters outside core",
    "context": "Core needs a stable boundary.",
    "decision": "Keep adapter implementations in the providers package.",
    "alternatives": [],
    "consequences": [],
    "constraints": [],
    "scope": ["packages/core"],
    "revisitWhen": ""
  }
}
```

Optional `checks` use the same schema as a new proposal. The transfer contains no
source id, project identity, status, review history or approval. Source-project
`supersedes` links are omitted on export and rejected on import; choose any local
replacement relationship explicitly in the draft. Unexpected fields and unsupported
versions are rejected. Exported scope/check paths stay relative and require review
for the target project. Export does not execute checks or certify target compliance.

`/adr export-json <id>` returns the same JSON. `/adr preview-import <portable JSON>`
returns validated content without writing, while `/adr import <portable JSON>`
explicitly saves through the normal proposal path. In a fresh target project this
creates a new local id in `proposed` state, requiring its own acceptance. Existing
identical local records are deduplicated and keep their current review state; an
import cannot reopen a rejected decision or change a prior local acceptance.

Transfer text is limited to 60,000 characters and 128 KiB of UTF-8, with the normal
32,000-character normalized content limit. WebUI files must be valid UTF-8. Large,
invalid imports do not create records, and file reads finishing after a panel project
switch are ignored. This format transfers one
proposal's content; it is not a registry/history backup or a general Markdown parser.

## Declared compliance checks

An ADR can include optional `checks`. Their definitions are part of the reviewed
content hash; changing a pending check invalidates an older review, and changing
an accepted check requires a replacement ADR. Existing records without checks keep
their original content hash. The panel provides an editor and a **Run checks**
button for accepted decisions. `/adr check [id]` runs one accepted decision or all
active decisions; `/adr check-json [id]` returns the structured result.

```json
"checks": [
  { "id": "manifest", "kind": "file_exists", "path": "package.json" },
  { "id": "runtime", "kind": "json_equals", "path": "package.json", "pointer": "/packageManager", "value": "bun@1.4.5" },
  { "id": "marker", "kind": "contains_text", "path": "src/contract.ts", "text": "export interface Contract" },
  { "id": "no-marker", "kind": "excludes_text", "path": "src/contract.ts", "text": "LEGACY_CONTRACT" }
]
```

Text checks compare literal UTF-8 text. JSON checks compare a scalar value at a
JSON Pointer, including escaped object keys and numeric array indices. These are
specific assertions, not semantic import analysis or proof of an entire design.
Each decision supports at most 16 uniquely named checks. Paths must stay within
the ADR scope and the real project root; directory links escaping the project are
blocked. Commands, scripts, regular expressions and unknown check fields are rejected.

Before each native or owned-provider request, the host evaluates accepted checks
through the registered `read` tool's side-effect-free permission explanation. Only
an `auto` read is eligible: disabled tools, missing policies, `deny` and `confirm`
produce **blocked**, without consuming a one-shot approval or opening a dialog.
Portable commands apply the same host policy. No rule grants read or write access.

Results distinguish **pass**, **fail**, **blocked** and **not configured**. Missing
targets fail; unreadable files, invalid JSON/UTF-8, unstable files and limits block
evaluation. Runs inspect at most 32 rules, 1 MiB per content file and 4 MiB total;
exceeding a limit blocks the run rather than silently producing success. Use a
selected ADR when the project has more rules. Reports include decision revision,
content hash, timestamp and inspected-byte SHA-256 where content was read. Actual
file contents and actual JSON values are not returned. Reports are fresh evaluation
results, not persistent verification certificates. A changed decision set invalidates
in-flight results. The stable system prompt is preserved, and unchanged results do
not acquire new timestamp text in the model prompt on every iteration.

### What prevents an implementation from being marked done?

The default host rechecks the current accepted rules before `Agent.run()` returns
`done` after a mutating tool ran, including a failed call that could have written
partial output. Declined calls and read-only native turns do not trigger this gate.
Known file targets select intersecting ADR scopes, not just rules naming those
files. Global decisions always apply. For unknown targets (including shell tools)
and providers managing their own context, the host conservatively checks all
accepted decisions. A pre-existing failure in the selected scope also counts.

A failed or blocked verification gives the agent one repair opportunity within the
normal iteration budget. If still unresolved, the run returns `failed` with the
first problem instead of a successful final result. Inspect `/adr check` or
`/adr check #3` for details. The latest completion report is in
`context.meta.architectureDecisionCompletion`. This is a result gate, not a
write lock: it does not roll back edits, retract streamed text, block commits or
certify independent external workers. Separate ACP/WrongForge workers receive
rules, but their private operations are not verified by a prompt snapshot.

**No checks configured** means manual review, never automated proof. The review
panel and `/adr show` identify this before acceptance. `/adr check-json` lists
these accepted IDs in `unchecked` even if all declared checks pass. To add rules,
propose a replacement, review its scope and exact checks and accept it explicitly.
For constraints that require behavior, run the corresponding tests and record the
evidence in review. A file or literal assertion cannot prove that a test passed.

## Persistence and agent context

The registry is stored at:

```text
<WRONGSTACK_HOME>/projects/<project-slug>/decisions/decisions.sqlite
```

`WRONGSTACK_HOME` defaults to `~/.wrongstack`. Project identity and linked checkout
behavior use the existing `resolveWstackPaths` convention. Working-directory changes
within the project do not select another registry. This initial registry is shared
at project level; it does not introduce branch-specific approval namespaces.

SQLite serializes writes with `BEGIN IMMEDIATE`; the current record and append-only
revision history commit together. The registry is independent of SAGE cleanup,
ranking, forgetting and the optional governance feature flag. Its directory is
protected as sensitive agent state, including SQLite WAL files. Ordinary file/shell
permissions remain in force; this is not an operating-system sandbox against code
running with the user's own privileges.

At every provider request, WrongStack reads a current snapshot of accepted
decisions into the live context tail. All active decision text and constraints are
included with scope, id, revision and content hash, without relevance filtering or
silent truncation. Older snapshots are explicitly historical. The stable system
prompt is preserved and transcript compaction does not remove the next request's
snapshot. `context.meta.architectureDecisionSnapshot` records the decision identities
used for that request.

This shared request boundary covers the native leader, native subagents (including
special-purpose prompts), and providers with `keepsOwnContext`, such as an ACP
leader. WrongStack-managed ACP and WrongForge workers also receive the same
snapshot at each task assignment, without rewriting the task supplied by the caller.
Steerable ACP turns check accepted decision identities every five seconds and
inject a changed snapshot through `_session/steering`. Unapproved proposal changes
do not trigger steering. Refresh uses `idleBehavior: promptRequired`, so an idle
peer is not asked to start an unsolicited turn. Timers stop on completion or abort;
failed delivery is not recorded as an applied revision.

Workers without active-turn steering, including the current WrongForge task
transport, receive changes at their next task assignment. Standalone external
clients that do not run through WrongStack still need client-specific context
hooks; MCP availability alone does not establish prompt delivery.

The live guidance asks agents to propose significant architecture choices,
recurring decisions and concrete revisit triggers. This first version does not run
a periodic autonomous proposal agent. Conflicts should be explained before the
conflicting work while independent tasks continue. Arbitrary prose constraints are
guidance. Only explicitly declared checks have deterministic pass/fail evidence.

## Boundaries of this version

Existing `docs/adr/` Markdown, legacy decision journals and SAGE decision memories
are not silently imported or upgraded into user approvals. JSON proposals, versioned
JSON content transfer and Markdown export are supported; general Markdown import,
SAGE projections,
branch-specific policy, standalone client hooks, task exception receipts and
semantic architecture analyzers are separate extensions.

## Validation

The normal Vitest suites cover persistence, project isolation, revisions and stale
reviews, atomic supersession, rejected proposal deduplication, model tools without
acceptance authority, native/owned-context request delivery, user command routing,
and panel interactions including stale replies after project switching.
The fleet suites also exercise a real ACP child-process handshake, initial prompt
delivery and a live refresh after user approval against an isolated protocol peer.
This proves the transport boundary, not compliance by a particular external model.

Run the browser flow with:

```sh
bun packages/webui/tests/architecture-decisions-browser-smoke.mjs
```

The smoke uses the real panel, portable command and isolated SQLite, replacing
only WebSocket RPC with a local fixture HTTP transport. It exercises proposal,
explicit acceptance, reload persistence and Markdown download, checks desktop/mobile
geometry and page errors, and writes screenshots under `.reports/architecture-decisions/`.
