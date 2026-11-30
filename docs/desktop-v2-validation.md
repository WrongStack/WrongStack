# Desktop v2 validation — 2026-10-27

This report describes the current dirty working tree, not a release certification.
The portable build contains the desktop executable and its separate WrongStack engine.
Initial implementation baseline: `38d075a6c8e1d0eacb1c603fcab4a6b204f11bc1`, with existing shared dirty work preserved.
The prompt-resource follow-up was finally built/checked against `75dd9964f7b75c0892e495b8bb78d2139e1ed061`
plus the scoped desktop changes. Other shared-worktree commits advanced HEAD during implementation.

## Experience changes

- Project groups organize the overview; multiple project branches can remain expanded.
- Session labels retain their project identity. Focused work has one context header.
- Chat, files, review and session tools remain immediately accessible. Project Memory, Kanban,
  Code Atlas, Files/Review/History, Chronicle and Automations open independently of conversation sessions.
- System/Light/Dark and all 13 canonical WrongStack paired palettes apply to the shell and live terminals.
  The original five-block mark and native icons are copied unchanged. Build-time synchronization
  keeps labels, paired swatches, mode-specific signals and neutral surfaces aligned with WebUI.
  Preferences persist in native SQLite; the renderer cache is only an initial-paint aid.
- SAGE opens a React Flow map of stored relationships and canonical record totals. The initial
  page sends bounded card previews, counts and metadata, with no full record/evidence bodies.
  Edges come only from persisted SAGE relationships; shared tags do not fabricate graph links.
  Nodes have explicit keyboard-accessible detail actions. Full records load on selection; the
  paged library and explicit edit/create/recover workflows remain available. Vector Memory and
  vector search remain separately mounted, independently requested workspaces.
- Kanban uses a visible project-board list with canonical summary counts/progress and Board/List
  task views. Details add contract dependencies, type, due date, effort, retry/cost limits,
  acceptance checks, notes, assignment, verification/file scope and canonical activity. Saving
  blocks task/board reselection and late responses cannot replace a different selected board.
- Code Atlas indexes real code and drills packages/files/symbols with a source drawer. Its
  Architecture, Subsystems, Dependency matrix and Change impact views use the same canonical
  graph. Impact walks directed incoming/outgoing references with explicit hop limits.
- SAGE and Vector Memory have separate surfaces. SAGE adds proposal review/accept/reject,
  named Doctor checks/repairs, audience eligibility, revision-protected evidence/retention editing,
  retrieval score breakdown and canonical file associations.
- Files adds a tree/folder browser, editable document tabs, acknowledged save/readback,
  external-change handling and file/folder mutations. A resizable bottom panel opens overview,
  structure, activity, anchored SAGE, diff and Code Assist. Review adds staging, commit/discard,
  split/unified line diffs, line notes and commit/branch/tag/file history.
- Atlas adds three layouts, explorer/sort, minimap, tour, centrality/relationship filtering,
  directed dependency paths, grounded SAGE evidence, file history and Code Assist. Relative
  project paths disambiguate repeated basenames in the explorer.
- Chronicle adds a project timeline, canonical filters/cursors/summary, detailed event evidence,
  confidence-labelled lineage graph, file navigation and collector health.
- Skills adds separate project/profile libraries, source ownership, bundled/foreign read-only
  views, create/edit/preview, validation/readback, draft protection and supporting-file navigation.
  Explicit file links can reveal Git-ignored source folders without changing default filtering.
- Files/Review/Skills beside a conversation now use the owning project service. Conversation
  engines receive no file reads; retained older engines can keep running. Relative links respect
  the conversation workdir while file tabs and drafts retain their project identity.
- Provider/model fields hydrate when journal replay arrives after the settings component mounts;
  an operator's edited selection is preserved.
- WrongStack profile settings work before adding any project. Searchable navigation leads to
  ordered fallback chains/named profiles, role/phase model and reasoning overrides, cost tiers
  with worker budgets/leader guards and optional shared-contract resource limits. Drafts survive
  section navigation. Saves read current values first, preserve independent nested changes,
  refuse detected same-field conflicts, and verify the actual result. This is not an atomic
  compare-and-swap transaction; a race after the preflight read is not eliminated. Clearing a
  limit restores inheritance. Zero main-agent iterations is accepted as unlimited.
- Kanban details separate Definition, Execution, Evidence, Breakdown and History. Execution reads
  canonical provider/model/skill/tool/capability catalogs, saves assignment policy and explicitly
  dispatches a real isolated worker. Results read the canonical lastResult field. Verification
  reports, manual splits and proposal approval/rejection have dedicated controls. Definition saves
  send only changed fields, preserving concurrent assignment settings.
- Atlas exposes Smart scope and All nodes. Layout no longer silently truncates at 160 nodes;
  a native 182-file fixture verifies full rendering and selecting a file beyond the smart budget.
- Native project/profile services require the exact bundled-engine build identity before reuse;
  an older human host retains its sessions while a matching service host uses a versioned directory.
- New portable builds use immutable directories and do not overwrite a running engine. A newer
  project-service host can coexist with an older host while sessions stay on their original host.

## Settings management follow-up

The working tree now adds dedicated global instructions, tool availability and model availability
settings. Global instructions use the canonical user document and revision token, support Markdown
preview, retain drafts between settings sections and require explicit discard on reload. Tool
settings show the real registry and its owner/permission/input metadata; mutations verify catalog
readback and persist through the active profile writer. Availability windows expose provider/model
targets, enabled state, weekdays, local times, IANA zones, blackout/allow-only behavior and a weekly
wall-clock preview. The engine remains authoritative for the combined scheduling decision.

Native verification caught tool toggles changing only the in-memory ConfigStore. A new regression
uses the real registry, ConfigStore and profile writer: the profile must retain fresh disk siblings,
and a write refusal must restore registry state and return a correlated error. Both assertions failed
before the persistence fix and passed afterward. The focused six backend suites passed 35 tests.
A native test also clicked the previous file graph before symbols loaded; it now waits for the
actual fixture symbol. An initial follow-up build failed because brand sync still copied icons from
the removed legacy shell; native icons now belong to this application independently. These failures
are retained under `.temp_files/desktop-v2-native/`.

Follow-up checks: 97 desktop tests (26 files), 35 focused backend tests (6 files), 10 Rust tests,
desktop/backend type checks (85/307 files), Biome (148 files), Cargo formatting and documentation
links (1505 local links, zero missing targets) passed. The 1.2.2 portable build
`378a4be7409e-3a47a9811cc1` compiled successfully. Its expanded native run passed the existing
project and settings-policy workflows, then failed on global-instruction revision handling before
reaching the tool/calendar workflows. The follow-up full native gate is INCOMPLETE; no full pass
is claimed for this build. Previous identity-named results do not certify these new workflows.

## Previous chat and composer follow-up

The desktop-owned composer now exposes session model selection/search and reasoning effort,
Message/BTW/Queue/Stop-and-steer modes, actual engine queue controls, stop/edit with draft protection,
and an original/refined/English refinement dialog with editing, retry and explicit approval.
The real profile refine-before-send preference is respected; its pending state blocks sending until
acknowledgement and readback. Default profile refinement was already enabled, so the ordinary-chat
fixture now deliberately disables it before testing direct send, then tests automatic refinement
separately. A clipped dialog was corrected and both dialog and composer are checked at 800 px.

| Check | Observed result |
|---|---|
| Desktop tests | PASS: 106 tests / 27 files |
| Backend focused tests | PASS: 66 tests / 5 files (session prompt queue, conversation operations, model operations, preferences and mailbox) |
| Type checks | PASS: 89 desktop source files and 307 backend source files |
| Biome | PASS: 152 desktop and changed backend files |
| Portable engine, Vite and Tauri build | PASS: 1.2.2, `8313cd4893ba-bb2549870276` |
| Standard-host native composer scope | PASS: `composer/native-result-8313cd4893ba.json`; isolated cleanup completed |
| Companion-host native composer scope | PASS: `composer-companion/native-result-8313cd4893ba.json`; isolated cleanup completed |

The queue correlation tests observed two assertion failures before the backend change and both
passed afterward, alongside the legacy controls. Correlated queue mutations now receive an
acknowledgement or refusal; a generic correlated error rejects the originating desktop operation.
Queue execution remains engine-owned. Drained user turns appear once, foreign-session frames are
ignored and a delayed snapshot cannot restore an already-started prompt.

The native composer cases ran actual portable Tauri/WebView2, native IPC, production engine and an
authenticated loopback provider. They exercised model/effort save/readback and Auto inheritance;
BTW without a second provider turn or abort; persistent queue add/remove/reload/drain; refusal to
steer over pending queue entries without losing the draft; abort/restart steering; stop/edit with
existing-draft protection; bilingual refinement, keep-original, editable English approval and
automatic refinement while preserving Queue mode. Both runs also retained the existing real
clarification submit/cancel/reload and appearance checks. There were no renderer page errors.

This is an explicitly scoped composer PASS, not a new full-native or release certification. The
previous settings-management revision/cleanup failures above remain unresolved by this round;
that workflow is not included in the focused composer mode. The default native suite still runs
all project/settings workflows and now includes the composer exercise as well. External provider
quality, the entire WebUI action inventory and long-running concurrency are not certified.
The [chat action checklist](desktop-v2-chat-parity.md) records the remaining work without counting
buttons or navigation routes as parity. Evidence is retained in `.temp_files/desktop-v2-native/`.

## Prompt resources and context follow-up

This source snapshot adds project-owned prompt resources and session-owned context controls to
purpose-built desktop dialogs. The project header opens the library before any desktop conversation
exists. Composer shortcuts open the same resources without selecting a different project's runtime.
Templates provide categories/search/favorites/recent, Markdown details, required/default/enum/multiline
variables, append-to-draft/copy, verified user-template creation and an unsaved-close guard. Creation
uses a fresh collision preflight, not an atomic same-title compare-and-swap contract.

The journal reads actual original/refined records, exact session/date/category filters and bounded
windows. Its history button stays beside the composer. The standalone bootstrap now installs Core's
canonical recording middleware; original and approved refinement text survive queued persistence.
Host-generated runtime auto-wakes are excluded. Reads use independent project runtimes, not a
conversation engine, and do not create desktop conversation records.

The input adds project file references, canonical skill mentions, keyboard completion/caret ownership,
sticky Up/Down prompt recall and a desktop slash-command registry. Enter/Tab on a mention selects
without submitting, even while the catalog is pending or empty. File chips remain isolated on session
tab switches and survive refinement; stop/edit and queue-copy restore their reference metadata.
The provider receives explicit root-bound references and complete-read instructions, while human
message bubbles show file chips. Unsupported slash commands retain the draft instead of reaching
the model. Literal slash text uses double slash. Reference drafts are not yet durable across restart.

Context inspection shows the engine's calibrated current estimate separately from cumulative billed
usage. Effective instructions require an explicit read. Repair, normal/aggressive compaction and
provider-context clear use correlated acknowledgements. Clear requires confirmation and retains
native/disk session identity. Failed reads show an unavailable state rather than fabricated zero usage.
The full editable context/mode/residency workspace remains acceptance work.

Runnable regressions observed before/after evidence on the real production paths:

- Session context correlation failed its request-ID assertion while the legacy socket control passed;
  both pass after the route wrapper change.
- Core's canonical journal writer control passed while the standalone user-input pipeline wrote no
  journal record. The installed recorder now passes original/refined persistence and runtime exclusion.
- A direct human request did not receive its correlated acceptance; legacy controls passed. Direct
  submissions now acknowledge acceptance/refusal while retaining the real human user-turn origin.
- A native session-tab replay exposed stale running state and misrouted normal input as BTW. Delivery
  now waits until journal replay catches up. A Rust boundary test also proved the byte-bounded page
  could contain fewer than 200 events with more still pending. The host now reports an explicit
  continuation flag for both count and byte limits; the unchanged assertion is green.

Source checks for this follow-up: 114 desktop tests / 28 files, 82 focused backend tests / 6 files,
259 protocol tests / 15 files, 11 Rust tests, 96-file desktop typecheck and Biome over 180 files passed.
The backend typecheck passed over 308 source files. Cargo formatting and 1526 maintained local
documentation links also passed with zero missing targets.

The final portable build is `0cfbeb6a1c35-0d0505db8780` (1.2.2):

| Artifact | SHA-256 |
|---|---|
| Desktop executable | `0cfbeb6a1c3542ecf1c33d1184cdc134f8cb1a83c9edb805a2f28367399f88c5` |
| Bundled engine | `0d0505db8780bbe3477661bf037e80d5bff6db1df00236b37e334c462c58597e` |

Its standard-host and companion-host extended composer scopes passed all assertions and isolated
cleanup. Results are `composer/native-result-0cfbeb6a1c35.json` and
`composer-companion/native-result-0cfbeb6a1c35.json`. The native runs use copied portable binaries, actual
Tauri/WebView2/native IPC and the production backend with an authenticated loopback model fixture.
No external provider call or WebUI frontend was used. Earlier extended resource runs passed standard
and companion scopes on `d7bb03be2229-a5a8f20ae589`; those are historical identities.

The current run verifies project resources with zero conversations, template creation/variables/
favorite/recent/append/draft protection, journal originals/refinements/reuse/project isolation, @/$
keyboard selection without submit, references/tab retention/actual provider input, input recall,
native slash routing, effective instructions/repair/clear with native session count unchanged and
compact layout. The earlier model/effort/BTW/queue/steer/refinement/question/appearance flows remain
in the same scope. Renderer page errors were empty. Screenshots confirm the wide library toolbar
and settled context estimates after repair.

A scoped 205-file commit attempt passed corruption, logging and staged-import guards, then the
Core API snapshot hook refused regeneration because other snapshot inputs were dirty. No commit
was created and no hook was bypassed. The alternate index excludes unrelated shared work; its
reviewed diff and refusal log remain under `.temp_files/desktop-v2-commit/`.

The earlier full-native settings-management revision/cleanup failures remain unresolved by this
composer scope. Full WebUI parity, full coverage/release gates and external-provider quality are
not certified. Failure evidence is retained under the owned native evidence directory.

## Image and PDF attachment follow-up

Desktop-owned attachment processing now supports file selection, clipboard files and HTML file
drop events. Images are decoded locally, classified from their byte signature, normalized when
needed and capped at a 2048 px long edge / 4 MB processed size. PDFs retain their original bytes
and have an 8 MB per-file cap. Image/PDF counts are separate (8/4); whole-message and persisted
queue payloads have explicit, tighter frontend budgets. The canonical engine independently checks
MIME, bytes, PDF structure and model/fallback support. No WebUI component is imported.

The composer shows removable image thumbnails and named PDF cards without adding a permanent
panel to empty chat. Drafts are owned per session and survive tab navigation within the current
UI process. Files stay attached through refinement cancel/apply/approval; refinement operates on
the text only. Direct submissions require actual engine acceptance before clearing the draft.
Running Message/BTW with files visibly queues a new turn instead of sending a text-only mailbox
message. Stop-and-steer retains the files, and stop/edit restores the previous turn's media.
Queue copy explicitly says Copy text only when binary files remain in the engine queue. Persisted
PDF blocks now retain their filename and data in the drained conversation frame, with a regression
using the real QueueStore load/drain path. Conversation images open an explicit local preview;
PDFs use readable file cards. Remote or arbitrary data URLs are never fetched for these previews.

Native requests were previously capped at 1 MB and replies at 4 MB. A valid short-frame control
passed while a greater-than-1-MB attachment failed the real frame reader. The same assertion passes
after bounded 20 MB requests / 24 MB replies; incomplete and oversized frames still fail. Large
requests first query the host's supported request size, so retained older human hosts are refused
before transfer rather than being restarted. Older engines without direct user acknowledgement
cannot silently accept-and-discard file drafts. Existing user processes were not restarted.

Windows shell and project windows opt into HTML drag/drop using the installed Tauri API; file
drops outside an explicit workspace cannot navigate the shell away. Synthetic clipboard/drop events
exercise the actual WebView renderer path; they are not evidence of a physical OS file drag gesture.

The first native attempt used an unknown custom model without image-input capability. The engine
refused its vision fallback (present_artifact containment), kept both files and text in the draft,
and issued no provider turn. That is not a successful image-delivery result. Custom endpoint setup
now includes an explicit image-input capability checkbox, defaulting off; the isolated fixture uses
it rather than forcing all custom endpoints to advertise vision. The fallback's containment refusal
is not changed or certified by this round. The actual PDF processor successfully reached that
later image-routing refusal, so this failure was not a missing PDF runtime asset.

One intermediate dependency build reported missing contracts declarations after that package had
already built, causing module-resolution cascades. A later read found those declarations restored.
Concurrent shared output changes are a possible explanation, not an established cause. No unrelated
source was edited for those diagnostics. The complete retry built successfully.

Source verification: 125 desktop tests / 29 files, 83 focused backend tests / 6 files, 12 Rust tests,
and desktop/backend type checks over 98/308 source files passed. The current native identity and complete run results follow below.

The attachment-only build 6bebcd781651-afd3265efe3c passed standard and companion extended composer
scopes with isolated cleanup. Its retained reports are composer/native-result-6bebcd781651.json and
composer-companion/native-result-6bebcd781651.json. Two intermediate failures were harness defects:
the local provider's unanchored hold matcher interpreted an older quoted prompt as a current hold;
a PDF filename selector incorrectly required the combined name/size element's text to be exact.
The model-input, file-retention and queue assertions were not removed. These reports predate the
additional reply-boundary fix below and do not certify it.

Visual review of the real native transcript exposed a separate renderer defect: repeated backend
stream ID current appended a later answer to a historical bubble. A regression failed with one
merged answer while eight projection controls passed. The renderer now appends only to the active
trailing assistant stream; a completed or intervening user turn creates a distinct reply identity.
The same regression and the full 125-test desktop suite pass. Native assertions require the current
answer's Markdown heading in the assistant article immediately after the current user turn.

The final portable identity is 83a655728f00-22c9ed087701 (1.2.2). Both standard-host and
companion-host extended composer scopes passed with this exact pair of binaries, zero renderer
page errors and completed isolated cleanup:

| Artifact | SHA-256 |
|---|---|
| Desktop executable | 83a655728f00c662055435eada3553520bb22c27387e83a9799785054474730b |
| Bundled engine | 22c9ed08770180abeae0e63609572658fc57a8b615ae0a1e5c408778c6328629 |

Reports are composer/native-result-83a655728f00.json and
composer-companion/native-result-83a655728f00.json. They cover the greater-than-1-MB native request,
actual image bytes / extracted PDF text reaching the provider, local preview decoding, the new
reply-after-user assertion, invalid PDF refusal without a phantom user turn or discarded draft,
image decode refusal, session-tab draft retention, renderer paste/drop, refinement cancel/approval,
engine queue reload/drain and stop/edit media restoration. Compact and full-size native screenshots
were inspected. Physical OS drag gestures and external provider quality remain outside this scope.

Scoped Biome passed over 176 files; Cargo formatting and 1526 local documentation links passed
with zero missing targets. The 212-file alternate commit index was regenerated and reviewed. A
read-only evaluation of the actual snapshot hook still reports fail because unrelated snapshot
inputs are dirty; no new commit or hook bypass was attempted for that unchanged blocking condition.

Durable unsent media recovery across app restart, a full document viewer, physical OS clipboard/drop
QA and external-provider image/PDF quality remain acceptance work. This scoped composer run does
not replace the unresolved default-full-native settings-management gate or certify WebUI parity.

## Previous certified snapshot checks

| Check | Result |
|---|---|
| Desktop Vitest | PASS: 94 tests, 25 files, including nested settings merge/conflict/deletion, persisted-only SAGE graph edges, canonical branding and existing knowledge/files/skills contracts |
| Native Rust tests | PASS: 10 tests, including exact engine-build service compatibility, project/service ownership and bounded request-pool concurrency/queue/drain |
| Backend focused suites | PASS: 77 tests / 3 files in the final focused memory-handler/memory-route/preferences run, including summary-only payloads, bounded graph roots and the unchanged full-record contract. Prior focused Kanban/provider sets are historical evidence; this is not the entire backend suite |
| Desktop and backend typecheck | PASS: 81 desktop files and 307 backend files in the final source check |
| Biome and Cargo formatting | PASS on the changed desktop/backend files |
| Backend dependency closure, standalone engine, Vite and native release build | PASS |
| Documentation links | PASS: 1509 local links, zero missing targets |
| Two standalone engines in one project | `5c016c9c96b7` engine PASS; latest standalone-only probe NOT RETESTED. The current native UI run separately exercises two live agent processes and their local-provider turns |
| Full portable native UI smoke with companion host | PASS: current 83c5a7ce1d39-41e0fb0c9513; full functional flow, settings policy persistence/concurrent edits, summary-first SAGE React Flow, all 26 palette/mode combinations and isolated cleanup; companion/native-result-83c5a7ce1d39.json |
| Standard-host full native smoke | PASS: current 83c5a7ce1d39-41e0fb0c9513; full functional flow, all 26 palette/mode combinations and isolated cleanup; native-result-83c5a7ce1d39.json |

Previous verified portable identity: `83c5a7ce1d39-41e0fb0c9513`, retained in the identity-named
`apps/desktop-v2/dist-native/` directory. `latest.json` can advance before native certification. Standard completion:
`2026-10-26T18:37:55.869Z`; companion completion: `2026-10-26T18:42:01.699Z`.
Both runs finished all assertions, recorded no renderer page errors and completed isolated cleanup
before writing PASS. The existing primary host and human engine were left running.
Earlier identity-named results are historical evidence; a functional PASS does not certify
long-running startup or renderer stability.

The native runs checked the original rendered logo and all 13 pairs in both modes against the
canonical primary, paired accent and neutral surface values. Primary-button and body text met
4.5:1; saved appearance, legacy preference migration, OS mode changes, an 800 px layout and
live terminal theme updates passed. The largest emitted JavaScript chunk is 352.52 kB,
below Vite's 500 kB advisory threshold.

Native verification exposed and corrected stale Memory filter results, a write/filter race,
an invalid form minimum for the engine's valid zero continuation budget, and Atlas selection
loss during an index refresh. Backend tests caught and verified the fix for an MCP socket
identity regression introduced by reply correlation. The local provider fixture now tolerates
engine-generated context notes after tool results, and the restart test waits for the entire
saved navigation state before closing the UI.

The standard-host run reached its first chat request and the bundled engine crashed with:
`Failed to start HTTP Client thread: The paging file is too small for this operation to complete. (os error 1455)`.
Evidence is retained in `89433510-6b2c-4869-8a5b-80735cb726ff.log`. This is an observed failure,
not a passing standard-host certification. No Windows paging settings or unrelated processes
were changed. Failure screenshots/CDP shutdown are now bounded so a stalled WebView cannot
prevent isolated test cleanup. Startup waits use the native runtime's 90-second startup budget
rather than the ordinary 20-second control timeout.

The current passing standard-host run verified these portable artifacts:

| Artifact | SHA-256 |
|---|---|
| `wrongstack-desktop-native.exe` | `83c5a7ce1d39d28e19e0bb0820f02faa68a68a9a934573aaafc9c6cf6494f8f1` |
| `wrongstack-engine.exe` | `41e0fb0c9513c25a2964db8acdb4838a02c17d403e53c86e9bcd4e3dc793ae69` |

The expanded standard-host run verified, in the actual Tauri/WebView2 application:

- SAGE proposal accept/reject, Doctor repair, audience selection, protected retention/evidence
  edits, score breakdown and separate vector status, without desktop sessions.
- File tree/evidence panel/resize, canonical anchored SAGE, structure/activity, create/edit/save,
  external-change reload, rename/move/delete, unified/split diff, line notes and stage/unstage.
- Atlas layouts/minimap/tour, directed dependency highlighting, SAGE provenance, source/history
  and working-file navigation. Commit history/ref selection and committed file diff also passed.
- Chronicle query filtering, 105-event cursor pagination, real three-event/eight-relationship
  lineage and file navigation. Fixture events were appended through the canonical project owner.
- An authenticated local-provider Code Assist run, with no new desktop conversation record.
- Project/profile skill discovery/create/edit/readback, invalid-document refusal, draft-leave
  protection, ignored supporting-directory reveal and canonical file selection, with zero sessions.
- Conversation-side file access through project services, project Code Assist after profile setup,
  and saved provider/model hydration after remounting settings.
- Existing provider setup/encrypted-vault/stream/error, real clarification/Markdown, theme,
  three PTYs, UI reload/restart and saved-provider use in a new engine process.

Renderer errors were empty, both portable checksums matched, and cleanup completed before the
PASS record was written. This is native workflow evidence, not full WebUI or release certification.

The final native flow additionally verified read-only SAGE record navigation before explicit
editing, the richer task inspector and its persisted assignment/report/split data, provider
catalogs with request correlation, and real pinned-route task dispatch without creating desktop
conversation records. The isolated local model returned a result visible through the canonical
assignment `lastResult` field. Atlas rendered the complete 182-file fixture as well as the explicit
160-node smart scope.

## Existing-workspace visual check

The final executable was opened against the retained primary host. The original mark and
persisted appearance rendered correctly. A subsequent navigation attempt was interrupted by
detected user input, so no successful live-project graph inspection is claimed for this build.
The isolated native runs separately verified the graph, record-detail action, real relationship
labels and the new settings editors at desktop and compact widths.

The previous branding build was also visually checked against the retained workspace: Appearance
showed all 13 pairs and migrated the saved dark/Copper choice to Rose & Copper. No existing task,
memory or conversation was edited during these visual checks.

The retained human conversation reported `Engine is disconnected` when the new UI restored it.
Its original host and engine processes remained alive. They were not restarted or replaced.
The isolated current-build session/restart tests passed; this observation does not establish
working reconnection for that retained historical session. The earlier visual pass separately
showed nine Kanban tasks and 87 SAGE records in an existing registered project.

## Current settings and SAGE interaction evidence

Both final runs verified, with zero desktop conversation records:

- Ordered fallback-chain editing/reordering and named profile creation with canonical readback.
- Role-specific provider/model, fallback-profile and reasoning-mode/effort/preservation overrides.
- Cost tiers, spend/count/token budgets, role-to-tier routing and leader switching guards.
- Shared engine limit bounds, an invalid lower-bound input, clearing a limit back to inheritance,
  saved zero main-agent iterations and drafts retained across section navigation/discard.
- A real out-of-band preference write: independent nested profile edits survived; an edit to the
  same chain was refused before writing, retained its local draft and offered explicit reload.
- React Flow default navigation, bounded summary-only SAGE payloads, stored directed relation labels,
  zoom and a keyboard-triggered full-record detail fetch. The optional library and lifecycle
  deletion/recovery assertions continued to pass. The SAGE map does not request the vector store.

The first expanded native attempt reached a visible graph but exposed a missing explicit record
action: React Flow nodes were groups. Cards now provide keyboard-accessible detail buttons.
The next attempt saved fallback profiles but found ambiguous select labels; explicit accessible
names now identify each profile/tier/reasoning selector. Both unchanged workflow assertions passed
in the final runs. Failure logs are retained as `failure-sage-node-open-e944.log` and
`failure-settings-select-label-0a516.log`.

Two intermediate engine builds failed during declaration emission: one could not resolve contract
declarations from vector-memory; the next saw an overload mismatch in a concurrently changing
connection-lifecycle file. Focused builds and the final complete dependency/native build passed.
No unrelated lifecycle source hunk was edited for this work.

## Current interaction regression evidence

The first new native run (`73471ec3e87b-20a09cee36c2`) exposed task reselection while a
definition save was still awaiting acknowledgement: the old save then closed the inspector
and discarded the next acceptance-check draft. The final build disables task/board reselection
during the write and rejects stale board responses. The same native save/reopen/check flow
passed with the final build, including persisted due date, effort, checks, notes and assignment.

Two intermediate harness failures were test expectations: a capture still expected graph nodes
on SAGE open after the deliberate library-default change; an Atlas label selector matched both
a node title and its subsystem name. The final test targets the library and the impact node title.
No assertion was removed from the affected user workflows.

## Current native QA environment

The final full runs used an owned, bounded 12 GiB Windows job with kill-on-close cleanup for only
their newly spawned test process trees. The parent explicitly allowed breakaway. The standard
run peaked at 8,049,729,536 bytes; companion peaked at 8,050,286,592 bytes. No existing user process
was assigned to that job and no parent job, paging or Windows setting was changed. Earlier
read-only probes inside the test parent reported an 8 GiB job limit; this does not prove the cause
of earlier WebView/engine exits. Runner scripts and logs remain under
`.temp_files/desktop-v2-native/` for evidence.

## Observed stability limits

The `f9ff51867bf9-20a09cee36c2` and first `c20fbe62bebe-20a09cee36c2` standard attempts each lost
an additional engine at startup with Windows exit code `0xC0000409`. The latter passed when rerun
without changing its binary or assertions. Records include `failed-state-f9-startup.json`,
`failed-state-c20-startup.json` and the corresponding engine transcripts. The cause remains unresolved.

A read-only diagnostic caller reported no enabled process/job committed-memory cap. The detached
test runner's own job query returned access denied, so its limits are **unknown**. A later system
snapshot reported 163,145,039,872 committed bytes out of a 272,364,335,104-byte limit (59%); this was
not a measurement inside the failing engine. These observations do not establish crash causality.
The diagnostic uses [QueryInformationJobObject](https://learn.microsoft.com/en-us/windows/win32/api/jobapi2/nf-jobapi2-queryinformationjobobject)
and the documented [extended limit structure](https://learn.microsoft.com/en-us/windows/win32/api/winnt/ns-winnt-jobobject_extended_limit_information).
Those earlier diagnostic probes changed no job limits, Windows paging settings or unrelated processes.

The first expanded native run (`f59de3621836-f06b89d4d2da`) passed SAGE proposal accept/reject,
Doctor repair, audience/retention/evidence/retrieval, the file evidence drawer, file mutations,
save conflicts, Git diff/review/stage/unstage and three-PTY UI reattach. Its subsequent agent
engine exited with Windows code `0xC0000409` after configuration loading began. No cause is
inferred from that code alone. `failed-state-f59.json` and its engine log retain the failure.
An expanded Atlas test initially stopped because its selector matched two `index.ts` files;
the test now selects the source directory explicitly, and the UI displays relative directories.

## Earlier baseline proof

The earlier native runs exercised the previous eight mode/palette combinations; primary-button and body text
contrast met 4.5:1. System changes, saved appearance, live terminal colors, 800 px layouts,
three PTYs, UI reload/restart, native provider setup, encrypted credentials, Markdown/copy,
project-file links, and the real clarification tool passed their individual checks.
Memory create/edit/refused deletion/explicitly authorized deletion/recovery and Automation
preview/save/enable/queue/cancel/disable also passed in the native UI.

Earlier complete runs failed at the additional agent session: a native engine exited with
Windows code `0xC0000409`, one WebView target crashed, and one host log recorded an OS-thread
creation panic. The host now reuses eight request workers with a bounded 24-request queue;
worker creation errors are returned during startup instead of panicking per renderer poll.
The test closes old CDP connections and uses normal daemon idle settings. The standalone
two-engine control passed, but it does not by itself certify native UI lifecycle stability.

The final smoke writes `.temp_files/desktop-v2-native/native-result.json` only after all behavior
checks and cleanup succeed. Screenshots and failure logs remain beside it for review.
The first passing request-pool run is retained as `native-result-after-request-pool-1.json`.
Those earlier successful runs verified these portable SHA-256 identities, not the current build:

| Artifact | SHA-256 |
|---|---|
| `wrongstack-desktop-native.exe` | `5003b384ef6b2ca33d449561c58b85018f16c0479bde8118fd2c27dcf1c9f640` |
| `wrongstack-engine.exe` | `3093aa7637d4d156b6ea6a79c213b560d9acfd5b7cd5e16fa6fcbf8b872976f6` |

## Cleanup limitations

Automatic approval review rejected cleanup with the reason `blocked by policy` for these owned
test directories. They were left untouched after rejection:

- `C:\Users\ersin\AppData\Local\Temp\wrongstack-desktop-v2-sPgQxN` (earlier run).
- `C:\Users\ersin\AppData\Local\Temp\wrongstack-desktop-v2-4WsGq5`.
- `C:\Users\ersin\AppData\Local\Temp\wrongstack-desktop-v2-urDACb`.

Windows cleanup also returned `EPERM` for these failed-run directories:

- `C:\Users\ersin\AppData\Local\Temp\wrongstack-desktop-v2-RUfbcC`.
- `C:\Users\ersin\AppData\Local\Temp\wrongstack-desktop-v2-HlNL1c`.

New test cleanup targets only processes whose command lines contain that run's unique directory,
including the private session-host copy, engine daemons, and WebView profiles.

## Uncertified

Full WebUI functional parity, long-running multi-agent stress, the complete coverage/release
matrix, hosted CI, signed installers/updates, macOS/Linux, external provider authentication,
live model quality, Docker worker execution, and GitHub publication are not certified.

## Approval, activity and next-step source checks

The current desktop source passes 135 tests in 32 files and its typecheck covers 102 files.
Approval cards now display structured arguments, edit previews and policy choices; session activity
groups engine events by run and agent; completed-turn suggestions can be added to a draft. These
checks do not establish complete WebUI parity or certify every native policy path.

A full current-source desktop build was blocked by type errors in the concurrently modified Goal
package (`checkpoint.ts`, `goal-runner.ts` and `phase-graph-builder.ts`). Those unrelated changes
were left intact. A UI-only native build reuses the previously built engine with SHA-256
`22c9ed08770180abeae0e63609572658fc57a8b615ae0a1e5c408778c6328629`; it is not a full build of
the current source tree. The initial UI executable SHA-256 is
`fdaae63766ea2bd857a64efea80a0d623d110fae8fef53e6203b17eeb673fa37`.
An isolated native trial reached a real `exec` approval, received the
engine's resolution and executed the command successfully; its later timeout was caused by the
fixture repeating an earlier held prompt, so that trial is not an end-to-end pass.

After correcting the fixture, both standard and companion-host native composer scopes passed with
identity `fdaae63766ea-22c9ed087701`, verified portable checksums, exit code 0 and isolated cleanup.
It exercised actual exec allow, deny and remembered exact policy, engine acknowledgement,
structured run activity, completed next-step selection and explicit queue submission, alongside
the existing composer, resource and attachment checks. This used the reused engine described
above and an isolated local provider; it does not replace a full current-source build or the
unresolved full-native settings-management gate.

A subsequent UI-only build `9b039768dba9-22c9ed087701` includes the approval auto-follow fix.
Its UI SHA-256 is `9b039768dba9b0f3da3e6cdc42f51edc10d54fe16197320113374fd833f447c4`;
the engine is the same reused binary. Source tests, typecheck and the standard native composer
scope passed again, including a viewport assertion for the new approval actions. The companion
host was tested on the preceding UI build, not this subsequent one.

## Chronicle project insights (in progress)

Desktop requests project-wide provider, task and file metrics directly from Chronicle; timeline
filters do not apply. Earlier native runs displayed the provider but returned empty task and file
views. The project transport was attaching its internal engine session ID to every outgoing
message, inadvertently filtering project metrics. A regression test failed with that behavior and
passed after separating project/profile requests from session-bound requests. All 13 native Rust
tests passed. Native scope `chronicle` passed without any desktop sessions using isolated portable
build `e3f4d3a22359-a566141c2989`; real fixture provider, task and file records were displayed and
portable checksums verified. The standard composer scope also passed with the same build, including
session model/effort, queue, BTW, steer, media, approvals and next steps. The engine was compiled
from already-built workspace packages, not from a successful full current-source dependency build.
The earlier empty metrics results were caused by the transport scope, not an old-engine defect.
The full profile/settings native scope was not rerun after the transport change.

## Conversation draft text recovery

The session text draft is stored in the native SQLite registry and loaded on demand for its agent
session. Saves are serialized per session; empty drafts delete their row and write failures are
reported. Registry tests cover independent sessions, restart, clearing and rejection of unknown
or terminal sessions. The desktop suite passed 137 tests, typecheck passed 104 files, and all 13
native Rust tests passed. Native composer scope `623c9d698194-a566141c2989` passed, including
renderer reload, actual UI process restart, saved-text readback and clearing. Its engine was built
from existing package outputs, not a successful complete current-source dependency build. Draft
delivery mode was not persisted, and concurrent editing of the same session across windows and
abrupt termination during a pending save were not certified.

The subsequent native composer run `7789abec58b7-a566141c2989` also passed after adding durable
attachment and reference storage. It restored an image, a PDF whose encoded payload exceeded
1 MB, and a project file reference after UI process restart; the actual engine received the image,
extracted PDF text and reference, and their stored draft entries cleared after submission. Native
checks used existing prebuilt engine package outputs, not a full current-source dependency build.
Concurrent same-session window editing remains outside this proof.

The later composer scope `1926a6bb7d2d-a566141c2989` passed with persisted delivery mode. A
Queue selection, text, image, PDF and project reference were restored after UI restart, and the
queued attachment was confirmed removed from the saved draft before a further reload. Cleanup
failures after engine acceptance are reported as such rather than presenting the message as unsent.
The engine again came from existing package outputs. Abrupt termination during an in-flight save
and concurrent edits from separate windows remain unverified.

Draft writes now compare per-part SQLite revisions in an immediate transaction. When another
window has changed a part, this window retains its local edits, blocks sending, offers copy and
requires explicit confirmation to load the stored draft. The same application build was exercised
in two real native windows with conflicting text edits, explicit reload, and a stale send refused
before contacting the local provider. Native composer scope `ced6e0a613a8-a566141c2989` passed
with portable checksums verified and cleanup completed, including the existing media, queue and
approval scenarios. The engine used existing package outputs. The SQLite tests also cover old-style unversioned writes:
database triggers advance the revision so a new client detects those writes. An old client itself
can still overwrite without checking; mixed-version concurrent editing has not been certified.
The send-time revision check and engine delivery are separate operations, so a change arriving
between them remains a race; abrupt termination during an in-flight save is not certified.

The conflict UI now compares both versions and can keep either, including references, attachment
data and delivery mode. Replacing the stored version checks all reviewed revisions in one SQLite
transaction. Native composer scope `fe7be0cc3c60-a566141c2989` passed with two real windows:
both choices worked, a change made after comparison caused replacement to be refused, and an
explicit retry preserved the local image bytes. The portable checksum was verified and isolated
cleanup completed. Its engine used existing package outputs; this is not a full current-source build.

Automatic approval review rejected deletion of the isolated control directories below with
`blocked by policy`; they remain untouched:
`wstack-metrics-control-nY1dGT`, `wstack-metrics-control-2SqpJp`,
`wstack-metrics-control-diLirw`, `wstack-metrics-control-GOKN5S`,
`wstack-metrics-sqlite-control-HrW7ph`, `wstack-metrics-sqlite-control-H9l418` and
`wstack-metrics-sqlite-control-9gz18V`, all under `C:\Users\ersin\AppData\Local\Temp`.
# Project Goals native validation — 2026-10-27

The project-owned Goals workspace was exercised in the Tauri/WebView2 shell using portable
identity `e12d3dbef7da-a566141c2989`. An isolated project with no desktop sessions loaded a
persisted goal from the engine catalog, opened its phase and task details, and changed the task
to `review`; both the persisted graph and the selected UI value were read back. The compact
800 × 640 viewport had no document-level horizontal overflow, portable checksums matched, and
the renderer error list was empty. The native harness exited successfully after cleanup.

The native engine in that package was the existing compiled engine probe, built from previously
available package outputs; this is not a full current-source engine build or a proof of goal
planning, pause/resume/stop, retry, multi-project isolation, or live provider execution. Earlier
fixture-path and hidden-option assertion failures were corrected before the successful run. Three
fixture files accidentally written under the user's WrongStack project directory were identified
by their exact IDs and contents and removed; their parent directories were retained.

Desktop typecheck passed (105 files), and the desktop Vitest suite passed with one worker
(34 files, 140 tests). A prior default-parallel test attempt failed with memory allocation errors.

The follow-up native Goals run used portable identity `51d83e67cd2d-a566141c2989` and the
same prebuilt engine limitation. With no configured provider, a real assessment returned an
unusable result; the form showed the failure and retained the goal text. A stopped goal did not
offer live-only assignment, and catalog, task status persistence, compact viewport, checksum,
and renderer-error checks passed again. Active-run assignment and phase movement, a successful
provider assessment, and cross-window assessment contention were not exercised natively.
Desktop typecheck passed (106 files); the one-worker desktop suite passed 34 files and 141 tests.

Persistent project mission follow-up: portable identity `f4a4cfc0af79-a566141c2989` passed the
native Goals scenario with no desktop conversation. The UI created a mission, held a replacement
until confirmation, persisted the replacement, paused and resumed it, and cleared it while the
separate execution graph remained in its store. Filled mission and goal text areas retained their
accessible labels. The same run passed the existing goal catalog, task status, assessment-error,
compact viewport, checksum and renderer-error checks. The engine was still the existing compiled
probe, not a full current-source engine build. Refinement with a live provider and concurrent
mission writers were not verified. The editor checks the last observed mission identity, but the
backend mutation has no conditional-write token, so a change between observation and write can
still race. Desktop typecheck passed (107 files); the one-worker suite passed 34 files, 142 tests.

Project SDD follow-up: portable identity `9aa713d6c5d7-a566141c2989` passed native catalog and
dependency-graph checks with no desktop conversation. The fixture used the canonical SpecStore
and TaskGraphStore inside the isolated test root; the engine discovered the specification, its
task descriptions and the reported dependency. Both task-list details and the React Flow edge
were observed, worktree isolation defaulted off, the empty run catalog rendered, the 800 × 640
viewport had no document overflow, checksums matched, and renderer errors were empty. An earlier
graph assertion ran before React Flow had measured its nodes; the final test waits for the actual
edge. The native job exited successfully after cleanup. The engine remained the existing compiled
probe, not a full build of the current engine source.

The interview, approval/rewind/discard, run-start and live task control paths are wired to canonical
project messages, but were not exercised with a live provider or active worker in this native
scenario. Historical run detail, task splitting, lifecycle/rollback and complete model catalogs
remain pending. Live control requests are queued by the engine; the desktop does not synthesize
an applied result. Typecheck passed (110 files), the one-worker desktop suite passed 35 files and
146 tests, and the targeted Biome check passed.

SDD maintenance follow-up: portable identity `8e9e597e2ded-a566141c2989` passed the native SDD
scenario with the same prebuilt-engine limitation. The isolated fixture had no managed worktrees;
the cleanup returned a real zero-removed result. Project-wide SDD clear retained the specification
before confirmation, removed it through the engine after confirmation, and refreshed the empty
specification catalog. The UI displayed the structured lifecycle outcome. This proves empty
worktree cleanup and isolated artifact removal, not removal of real worktrees or Git rollback.
Task splitting is wired to the live-run command and explains the completed-container/dependency
semantics; active-worker consumption of that command remains unverified. The desktop suite passed
35 files and 148 tests; typecheck passed 112 files. Maintenance gating also has coverage for a
different active run in the project. Lifecycle replies have no request correlation token, so the
UI matches the pending operation within its project connection.

Requirements intake follow-up: portable identity `911041c70331-a566141c2989` passed the extended
native SDD scenario. The desktop created an intake draft through the real project API and read
back its original request with leading whitespace and trailing newline unchanged. It saved edited
information, recorded a question answer, prepared an SDD interview draft without starting a run,
submitted the intake and archived it. A concurrent API update advanced the stored version; the
desktop's stale save was refused with the engine's readable conflict message, retained the local
edit, and preserved the concurrent writer's value. No desktop conversation was created.

The native package used the existing compiled engine probe, not a full current-source engine
build. Intake cancellation, transport-failure idempotency, cross-project isolation, attachments
and suggestion generation were not included in this scenario. Desktop typecheck passed 113 files;
the one-worker suite passed 36 files and 151 tests. The first new HTTP test attempt was blocked by
an uninitialized browser global; isolating the native-request boundary fixed the test setup.

Requirement resources follow-up: portable identity `322b5abdba90-a566141c2989` passed the same
native scenario with a file-path attachment reference and related issue authored in the new
intake form. The real API returned those references from the persisted record and the desktop
rendered them as named evidence, alongside the original request. Existing edit/conflict/answer/
SDD-transfer/submit/archive checks passed again; the native job completed cleanup successfully.
The package still uses the prebuilt engine probe and is not a full current-source engine build.

Recorded suggestion previews and field provenance have focused rendering coverage. No live
suggestion generation or decision was performed: the project intake service factory currently
does not configure a generator, and the HTTP router has no accept/reject or append-resource
endpoints. Resource authoring therefore applies to draft creation; file contents are not uploaded.
Desktop typecheck passed 114 files and the one-worker suite passed 36 files, 153 tests.

Versioned intake resource/decision APIs follow-up: source HTTP tests initially returned 404 for
the new resource and suggestion-decision requests. The authenticated router now forwards
`POST /api/requirement-intakes/:id/resources` and
`POST /api/requirement-intakes/:id/suggestions/:suggestionId/accept|reject` to the canonical
service. Each requires a non-negative integer `expectedVersion`. The HTTP suites passed
103 tests in three files, including stale-write refusal, missing-version refusal, authentication,
submitted-record locking and original-request preservation through suggestion decisions.
Server typecheck passed 308 files and its package build passed; desktop typecheck passed
114 files and the one-worker desktop suite passed 36 files, 153 tests.

Portable identity `d5f7c45b084e-0b6c6576bb09` then passed the extended native SDD scenario:
the UI appended a second file reference to an existing intake, accepted a title proposal, rejected
an outcome proposal and read all results back through the real API. The original request stayed
unchanged and the existing edit/conflict/answer/SDD-transfer/submit/archive checks passed.
Proposals were produced by a deterministic test generator through the canonical domain service;
this was not live provider generation. The native job completed cleanup successfully.

This native engine includes the freshly built webui-server package; other workspace dependencies
were reused from available compiled outputs with `build-engine --skip-build`. It supersedes the
older prebuilt-engine-only limitation for these new HTTP routes, but remains distinct from a full
current-source workspace/release build. Configured live suggestion generation and durable form
drafts remain pending.

Native new-requirement draft follow-up: portable identity `6625ce086351-0b6c6576bb09` passed the
extended SDD scenario with two real native UI restarts and a second project window. SQLite stored
the original text, structured fields, added attachment/resource references and create-retry identity
under the registered project's identity. A different project had no draft. A stale window could not
overwrite the saved version or submit its stale form, and a saved version changed after comparison
was refused until compared again. Confirmed use of the saved draft restored the full form.

The test also simulated a server-accepted create whose reply had not reached the form: it retained
the prepared identity, restarted the UI and retried through the desktop. The API returned the same
record, the catalog contained one intake and the persisted draft cleared with a revision tombstone.
An initial regression test failed because JSON field reordering changed the submission fingerprint;
canonical object-key ordering fixed it. No live provider was called. Existing resource/decision,
edit/conflict/answer/SDD-transfer/submit/archive checks passed again, and cleanup completed.

The desktop suite passed 36 files, 156 tests; typecheck passed 116 files. All 14 native Rust tests
passed, including project isolation, reopening, stale clears and tombstone revision behavior.
The engine is the prior freshly compiled server probe with other available dependency outputs,
not a full current-source workspace/release build. At that checkpoint, persistence covered new-request text,
information and explicitly added references, rather than existing-record edits, answer text or
reference fields not yet added. An abrupt exit while the UI still reports saving can lose pending
input; the tested restarts wait for native save acknowledgement.

## Existing requirement edit and answer recovery

Portable identity `e9dc8dd1d5b6-a6cd0208de38` passed the extended native SDD scenario. Existing
requirements now retain metadata edits and per-question answer drafts in the native SQLite
registry, under separate project/requirement slots. Hydration preserves the original server
version used to start the edit or answer; restarting does not silently rebase a write. Local
draft writes are ordered and revision-checked. Conflicting windows retain their local text and
offer readable comparisons with confirmed saved/local choices; a changed comparison is refused.

The real Tauri test restarted the UI with unsaved metadata, restored the fields, advanced the
record through a separate API writer and verified that saving refused the stale version while
preserving the draft. It then restarted with an unsent answer, restored the text, advanced the
record again and verified the same refusal. Reloading the record retained the answer, and the
explicit **Use current record version** action allowed a reviewed submission. The acknowledged
answer cleared its native draft while retaining a revision tombstone. The screenshot
`.temp_files/desktop-v2-native/sdd/native-requirement-answer-restored.png` was visually inspected.
The complete scenario also passed the earlier create/retry, multi-window draft review,
resources/suggestion decisions, edit/conflict, SDD transfer, submit/archive and spec dependency
checks, with zero desktop conversations, no renderer errors and no horizontal overflow at the
tested compact width. Owned test processes and temporary data were cleaned up successfully.

The HTTP answer endpoint now accepts an optional validated `expectedVersion` and passes it to
the canonical service. The regression failed before this change (stale answer returned 200
instead of 409), then passed with the same assertion. Clients omitting the version retain their
existing behavior. Focused server verification passed 104 tests across three files; server
typecheck passed 308 files and its build completed. Desktop verification passed 160 tests across
37 files, typecheck passed 119 files, and all 14 native Rust tests passed. Targeted Biome checks,
documentation links and `git diff --check` passed.

The engine was rebuilt with the current server output and other available dependency outputs;
this is not full current-source workspace certification or a release build. No live model was
called. Reference inputs not yet added to a resource list, cancellation-reason drafts, configured
suggestion generation and broader desktop parity remain open. The tested restart boundary is
after native save acknowledgement; an abrupt exit during a pending save remains outside this proof.

## Provider model catalog, credentials and health

Portable identity `3d59b9326922-82e4e745f023` passed the focused `--models` native scope with no
desktop conversations. This scope uses the Tauri-owned settings UI and canonical backend services.
It exercised model search against the bundled registry, an empty search, review without saving,
custom definition creation/edit/removal, persisted config readback, stale-editor refusal and
explicit draft-close choices. Explicit false capabilities and free input prices survived;
unexposed reasoning options and pricing tiers were retained during edits. Removing a definition
also removed its saved model-list entry. Refresh rediscovered connections after an empty catalog.

The same run changed the active saved key, cancelled and confirmed deletion, observed the engine
selecting the remaining key, and cancelled/confirmed provider removal. Fixture keys remained
encrypted on disk and absent from renderer markup. These checks do not establish OAuth, vault
lock/rotation/export or external-provider access parity.

Quota verification used an authenticated local account endpoint through the real configured
provider quota reader. It displayed 30% usage, the reset clock and a $12.50 balance; a separate
reader failed visibly. Repeated refreshes used the canonical throttle without another HTTP call.
After that interval, a failed refresh of the previously successful reader retained its recorded
usage. No model prompt or external provider was invoked.

The standalone route previously omitted its runtime provider status tracker. The native waiting-room
case failed before that connection was made. Routes now expose the existing tracker and lazily
restore recorded profile entries; manual release/clear updates the profile status file and writes
readable audit events. The native test restored a blocked fixture, released it for the next probe,
cancelled and confirmed clearing, then read the actual tracker. A permanent real-tracker/filesystem
test also verified reopening after clear, preservation of another provider's row, audit readback
and retry after a malformed status document is repaired. This does not certify automatic failure
persistence and synchronization across every independent engine runtime.

Model registry, quota, status and audit replies now retain request IDs. Correlation regressions
were observed failing first and then passing; unrelated frames and legacy calls remain unmodified.
Focused server verification passed 83 tests across five files, typecheck passed 309 files and the
server build completed. Desktop verification passed 177 tests across 39 files and typecheck passed
123 source files. The native screenshots were inspected, the compact 800px checks found no
horizontal overflow, no renderer errors were recorded, and owned test cleanup completed.

The engine includes the freshly built server and other available dependency outputs. This is
focused native evidence, not full current-source workspace certification, signed packaging or a
release. Model writes use a stale-edit preflight and saved readback; the protocol does not expose
an atomic model-definition revision. Advanced schema authoring and restart-safe model-editor
drafts remain open. Evidence is retained under `.temp_files/desktop-v2-native/models/`.

## Project mailbox

Portable identity `41a0ebf2c931-baecef10dcbc` passed the focused `--mailbox` native scenario.
The mailbox is a project workspace, accessible with zero desktop conversations. The actual
project engine supplied its canonical root for fixture setup; the first fixture incorrectly
used the Windows registry's extended namespace path and reached a different mailbox. That test
setup was corrected without changing the project's path identity implementation. Its owned
temporary directory was removed after absolute-path and process checks.

The native UI grouped a real root/reply pair, rendered Markdown, required an explicit actor
for receipt mutations, marked a message read, completed and reopened it, and sent a reply with
the actual parent reference. A rejected wildcard assignment retained its draft and created no
message. Switching projects showed neither the first project's messages nor its compose draft;
returning restored the draft, which was corrected and recorded through the real send handler.
The test inspected registered agents, cancelled/confirmed a soft-delete, ran purge and compaction
through their canonical result contracts, and cancelled/confirmed a project-wide clear. The
final store query was empty and no desktop conversation was created. Compact layout had no
horizontal overflow and no renderer errors were recorded; owned cleanup completed.

Mailbox read/maintenance replies now retain request IDs. Five correlation assertions failed
before the route wrapper and passed afterward, without claiming unrelated frames. The focused
mailbox server suites passed 25 tests across four files. Desktop verification passed 186 tests
across 40 files and typecheck passed 127 source files. Model tests cover cyclic/missing-parent
threads, canonical aggregate unread semantics, invalid retention thresholds, duplicate pending
sends, acknowledgement/refusal state and project draft ownership. Draft retention here is
in-process; application restart and independent-window compose conflicts are still pending.
Sending is not claimed to be exactly once after an unacknowledged transport failure. The UI
keeps the text and directs the user to inspect recorded messages before retrying.

The engine uses the freshly built server with other available dependency outputs. This is a
focused native scope, not full workspace/release certification. Evidence is retained under
`.temp_files/desktop-v2-native/mailbox/`. The provider/settings build above also re-passed its
SDD/requirements scope after the standalone health changes.

## Project Kit and TechStack native workflows (2026-10-27)

Project Kit passed the real portable Tauri/WebView2 workflow on
`55b51cc81379-baecef10dcbc`. Its project catalog reads manifests, guides, typed schemas,
tests and source listings without importing executable kit modules or creating conversations.
The fixture module throws on import, making accidental execution observable. Native checks
covered optional nested fields, arrays, Boolean and integer controls, constraints, recorded
revision-verification gating, changed-source refusal, project isolation and an explicit draft
handoff into a previously unopened conversation. Existing text, references and queue delivery
mode survived the append. Verification-history entries were explicit recorded fixtures; this
does not claim an executed kit verification or run. Native cleanup exited successfully.

TechStack passed its focused native workflow on `502e32a54444-5ff5072f28f7` with no
conversation sessions. The test performed a real local inventory and checked its persisted
job/snapshot, then used the same isolated canonical SQLite store for explicitly labelled
registry/advisory/model display fixtures. It exercised dependency details and filters, workspace
navigation, distinction between observed evidence and model interpretation, historical trends,
selected remediation review/cancellation and project isolation. Markdown, JSON, SPDX and
CycloneDX reports crossed the native HTTP bridge. Compact layout and screenshots were checked;
the workflow and cleanup exited successfully. Report generation and controls are proven here;
successful disk downloads, live registry enrichment, real model research and package installation
are not claimed by this scope.

The native check exposed setup-mode onboarding being advertised as an available research model.
A regression test using the actual setup provider reproduced that mismatch before the fix.
TechStack now excludes setup and unconfigured providers from both advertised research models
and the research-stage accessor. The same regression passed afterward; the combined TechStack
HTTP suites passed 38 tests. The native fixture also observed the unavailable-model response
and research refusal. Its option-state assertion reads the DOM `disabled` property: the earlier
generic disabled matcher returned false even when that property was true.

Reviewed remediation targets now carry their snapshot identity and selected item details to the
execution endpoint. The server refuses changed targets, rationale, risk or snapshot identity
before calling the package executor. Focused tests cover accepted and rejected requests; they
do not claim native permission prompts or a real package mutation. Existing clients that omit
this optional reviewed-plan contract retain their prior behavior.

The HTTP bridge accepts bounded UTF-8 Markdown only for the TechStack report API and still
requires JSON elsewhere. It preserves the research endpoint's 60-second server deadline with
a 75-second transport deadline. Rust verification passed 15 tests, including real loopback
Markdown/JSON, authentication, scope, redirect and response-size cases. Kit and TechStack load
as independent UI chunks; the project workspace chunk returned below the build warning limit.
Desktop verification passed 200 tests across 42 files and typecheck passed 137 source files.

Mailbox live event refresh separately passed on `0c80e78551ef-baecef10dcbc`: the new thread
appeared before the test clicked Refresh. Its receipt, completion/reopen, reply, refusal/draft,
soft-delete, retention and project-isolation checks also passed with successful cleanup.

These packages rebuild the server and standalone engine while reusing other available workspace
dependency outputs. They are focused native evidence, not full current-source release certification.
Kit parameter drafts across restart, full execution diagnostics, larger dependency inventories,
cross-window job discovery and the remaining external-service workflows stay open.

## Native dead-code cleanup and shared-package follow-up (2026-10-27)

Portable package `120c1486fe53-5ff5072f28f7` passed the focused Project Kit, TechStack and
dead-code workflows with successful isolated cleanup. The dead-code case scanned actual
TypeScript files, selected an unused declaration, inspected its exact diff, cancelled the
execution confirmation without writing, then explicitly applied it with verification disabled.
The remaining referenced declaration survived. Result and scan scope remained project-owned
after navigation; another project did not inherit them. The test exercised backup review,
cancelled restoration, a newer-file conflict refusal and an explicitly confirmed overwrite that
restored the original bytes. It created no conversation sessions.

The first native restoration attempt exposed a UI result interpretation defect. The engine
returns the pre-restore conflict list even when force restoration succeeds. The desktop initially
treated that list as unresolved and kept the conflict prompt open after restoring the file. The
UI now excludes successfully restored paths from unresolved conflicts. A permanent regression
test covers ordinary refusal, successful overwrite and partial restoration. The same native
workflow passed afterward. No shared dead-code engine change was required.

The desktop suite passed 207 tests across 43 files; the updated dead-code subset then passed
all seven tests. Desktop typecheck passed 141 source files. Three focused existing engine suites
passed 36 tests for dead-code analysis, backup identity and non-UTF-8 fix handling. Rust's 15
tests and formatting checks passed. The native bridge now gives synchronous scan/preview up to
five minutes and apply/verification up to one hour, rather than abandoning them after 30 seconds.
These transport bounds do not create a cancellation API; the canonical dead-code HTTP surface
has no scan-cancel command.

This native apply case deliberately did not run typecheck. Long-running verification, native
rollback, atomic preview-to-apply revision binding, abrupt restart during a write and every
backup lifecycle remain separate acceptance work. In-process operation ownership prevents a
second action from starting merely because its workspace component was replaced; it is not a
durable transaction log across application restart. The package still reuses other available
workspace dependency outputs and is not a full release certification.

## Native Design Studio and complete backend build (2026-10-27)

Portable `024d66601f12-fb834681ae87` passed the focused Design Studio flow with successful owned
cleanup. It activated a real curated kit without conversations, saved scoped light/dark colors,
rejected invalid colors, adjusted semantic radius/density/font/motion controls, checked every
returned token against the canonical resolver, and exercised project isolation and reset.
Output cancellation left no file; an outside-project path was refused. Confirmed CSS output was
written and read back through the real native file bridge. Design verification displayed actual
file results and the count of files with no signal; absence of signal was not counted as a pass.

The native output test exposed an incorrect `files.read` payload in the new desktop workflow.
The shared route requires `filePath`; the desktop sent `path`. The production action now uses
the canonical field, and an integration test exercises materialization followed by file readback
through the actual server handlers and desktop operation dispatcher.

An earlier tuning assertion hardcoded a radius value incorrectly. It was corrected to compare
the requested semantic knobs against the canonical resolver; this was a test expectation error,
not evidence of a stale compiled resolver. A complete backend dependency-closure build and
standalone engine build subsequently passed. These builds do not certify full repository tests,
coverage, hosted CI or a signed release.

## Native project tools and Chimera review tracking (2026-10-27)

Portable `5b5a6df7b677-488fe7d2d8b6` passed focused Project Kit, TechStack, Dead Code and Chimera
flows through the compact Project tools menu, each with final `native-result.json` and successful
owned cleanup. The menu keeps Memory, Kanban and Atlas prominent and provides a keyboard-native
expandable list for the secondary project tools. The engine includes the complete freshly built
backend dependency closure.

Chimera used explicit recorded fixtures from two different core sessions. It listed both without
an open conversation, preserved report-specific notes through project changes, appended a note
exactly once, filtered reports/findings, and recorded triage, work, false-positive resolution and
reopening through actual stores. Parent report completion/reopening was observed on disk.
Report decision cancellation left its lifecycle unchanged. Full Markdown reports and claimed vs
observed checks were readable; citation verification was labelled separately from defect confidence.
The 800 px screen/document checks passed. Follow-up preparation preserved an existing native
conversation draft and did not send it or mark the report actioned. This is recorded-data UI and
lifecycle evidence, not a live LLM review.

The route now correlates all Chimera replies and accepts explicit `projectWide` catalog scope
independently of an incidental carrier session. Legacy explicit session filtering remains intact.
A native test control initially omitted the carrier identity while assuming it was injected by
the raw test RPC; it now supplies the explicit identity. The production route tests cover both
scopes and read errors. Focused Chimera suites plus the design output integration passed 22 tests
across four files. After adding review-policy source, the full desktop suite passed 220 tests in
46 files and desktop typecheck passed 152 source files. Native review-policy acceptance remains
separate until its focused run completes.

Portable `8e3d18db0454-488fe7d2d8b6` subsequently passed the combined focused review-policy and
Chimera flow with successful cleanup. The profile test saved every exposed review-policy field,
checked canonical preferences and extension configuration on disk, retained an unrelated
concurrent iteration-budget change, rejected an invalid delay and restored the values after
UI reload. Named profile selection cleared explicit reviewer overrides, and editing the model
cleared the profile. File limits above 50 and concurrency above 10 were accepted by the actual
backend; those are not engine caps. The effective fallback chain remains observed read-only
evidence and is marked stale while routing edits are unsaved. No LLM review was launched.

The final review package `00cc779eeee5-488fe7d2d8b6` passed the same native flow again, including
the additional guard that prevents deleting a named fallback profile still selected by continuous
review. The final native result was written after owned cleanup completed. Desktop and server
typechecks passed 152 and 309 source files respectively; targeted formatting/lint checks passed
without warnings, and the documentation check found no missing local links.

The focused Design Studio scope also passed on `00cc779eeee5-488fe7d2d8b6` through the new
Project tools menu, including theme editing, output/readback and project isolation; its final
result was written after successful cleanup. These focused scopes do not replace the standard
and companion full-native matrix, external-provider acceptance, full coverage or release gates.

## Native session inspection and reviewed checkpoint recovery (2026-10-27)

Portable `4ff8fd9135af-aba56b267e17` passed the focused `--recovery` flow, with both portable
checksums verified and a final result written after successful owned cleanup. The backend dependency
closure and standalone engine were rebuilt before packaging. The session workbench exposes History
& recovery through its contextual Tools menu, without adding controls to the resting composer.

Two real engine turns used the authenticated isolated loopback model fixture. The second response
was deliberately held: the desktop disabled checkpoint review and the server refused a raw rewind
request while the run was active. After completion, the workspace inspected the actual journal,
searched recorded event previews, showed prompt checkpoints and verified four retained messages
and 210 journal usage tokens. These differ from raw message-event counts and cached session-summary
counters; the desktop now requests the actual retained transcript length and loaded journal usage.

Explicit file-snapshot fixtures were seeded only after both turns stopped writing their journal.
The fixture model did not edit project files. Cancelling rewind retained the actual file bytes.
A later journal append invalidated the reviewed checkpoint; the confirmation was refused and
preserved the file. After refresh, confirmed rewind restored both recorded edits of the same file
to their original bytes, truncated later journal events, replaced the displayed/live conversation
and kept the separately saved composer draft. Retained-message and journal-token counters both
became zero. A second recorded snapshot outside the project was refused by the real rewinder;
the outside file remained unchanged, and the desktop explicitly showed that the conversation
had been rewound while a file restoration error still required attention.

The first native harness attempted a backend session-resume command; the native host correctly
refused it because desktop owns session lifecycle. That guard remains intact. Another fixture
attempt appended snapshots between turns; the live writer's later writes displaced the injected
records. The harness now seeds historical file evidence only after model activity ends, and
asserts actual restored bytes without weakening its original restoration requirement.

The route correlates inspect/checkpoint/rewind replies, reports checkpoint read failures and
provides an optional SHA-256 journal revision. Desktop confirmation checks a fresh checkpoint
snapshot and sends the expected revision; the server checks it again under the runtime session
transition gate. Existing clients may omit this optional revision. Rewind responses include actual
restored paths, file errors, removed events and retained-message count. A replacement replay is
sent even for an empty conversation. Before the fix, the desktop projection retained discarded
answers; its regression test failed on that assertion and now passes for empty/nonempty replacement
replays, while foreign-session frames and resets without a replay retain their existing isolation.

Repeated checkpoint indices use the engine's first recorded boundary, with snapshot counts
deduplicated by index for presentation. Counts remain snapshot entries rather than a unique-file
preview. The 800 px screen/document checks passed, no renderer errors were recorded, and the
history, successful recovery and partial-restoration states were captured for visual inspection.
The complete desktop suite passed 224 tests across 47 files; six focused backend suites passed
89 tests. Desktop/server typechecks passed 154/309 files, targeted Biome checks passed without
warnings, and the documentation link check passed.

This proof does not establish complete transcript search, project history/fork/resume/story,
redo, crash-durable recovery-operation state, full native standard/companion certification,
external-model quality or the release matrix. Journal revision checks and the runtime gate do
not make project-file restoration atomic against independent filesystem writers. Rewind follows
the engine's recorded snapshot semantics and can overwrite later manual edits; it is not a full
project backup or a Git checkout.

## Project conversation library and retained transcript (2026-10-27)

Portable `ff21d03a8ad8-920113da43c7` passed the focused `--history` and
`--history --companion` native scopes. Both verified the bundled checksums and wrote their final
PASS results after successful owned cleanup. The backend dependency closure, standalone engine,
Vite assets and Tauri release executable were rebuilt before these checks. This probe package
does not replace the installed application or the portable latest pointer.

The project-owned Session history workspace opens with no desktop conversation. It offers recent
100/200/500-entry catalog windows, summary/provider/outcome filters, recorded-name editing and
read-only transcript inspection. `/sessions` opens this workspace; `/history` remains the prompt
journal. Existing native conversations can be reopened by matching their actual engine identity
within the owning project. Reading an archive never resumes the agent or acquires another writer.

The native fixture used the canonical project session store and catalog registration, with 24
retained messages covering long text, reasoning, tool input/results and attachment metadata.
An early fixture omitted projectRoot and bypassed the catalog daemon; correcting the fixture
restored production-equivalent registration. A separate product defect hid populated journals
whose legacy summary counter was zero. The catalog now optionally supplies canonical emptiness
state; the desktop hides only confirmed empty journals and keeps unknown states visible.

Both hosts verified message paging, complete retained-text search within the selected transcript,
long-text continuation, role filters, no-match controls and revision-based stale-page refusal.
The proof deliberately appended one owned historical message, then required refresh before
continuing. Read and rename operations preserved the journal bytes, apart from that deliberate
append. A peer name change refused a stale local rename; a refreshed edit saved with readback.
Another project could not inspect the same journal. Reads kept the desktop conversation count at
zero. Only the final reuse scenario explicitly created a destination conversation, preserved its
existing draft, appended visible historical text without sending, and returned to that same native
conversation without creating a second writer. Screenshots and 800 px overflow checks passed.

The shared inspect route supports optional transcript-only pages and revision-checked text-block
reads. Pages contain at most 25 messages, 100 blocks per message and 60,000 text characters;
individual text chunks contain at most 16,000 characters and preserve surrogate pairs. Structured
tool input has bounded depth, fields and text. Image/PDF binary data and reasoning signatures are
excluded; PDF extracted text remains readable. The native project service boundary permits only
catalog listing, inspection and recorded-name editing from this family; conversation lifecycle
mutations remain desktop-session-owned and profile services refuse these project operations.

The complete desktop suite passed 228 tests across 48 files. Eight focused backend suites passed
94 tests, and all 15 Rust tests passed. Desktop/server typechecks passed 157/311 source files;
targeted Biome checks and Rust formatting passed. Regression evidence included the initially
refused native read boundary, transcript projection and canonical emptiness behavior.

Remaining work includes new-runtime resume/fork, cross-session full-content search, deeper catalog
pagination, persisted history selection/filters, richer story views, binary attachment viewers,
access beyond 100 blocks per message and full structured tool-input expansion. Compressed and
large-history acceptance were not run. Rename preflight is not an atomic compare-and-swap. These
focused native scopes do not establish the full standard/companion matrix, full coverage, hosted CI
or release certification.

## Reviewed native history resume and fork (2026-10-27)

Portable `d0a7e7e17119-5fa578243a82` extends the project-history scope with explicit Resume and
Continue a copy actions. Both use a separate native `session.restore` command. Missing sources,
alternate workdirs, invalid identity paths and unsupported modes are refused before tab creation.
The registered project root determines storage ownership. An older bundled-engine session host is
refused before dispatch, rather than accepting optional arguments and opening an empty conversation.
Existing conversations remain running; transferring them to the newer host is not implemented.

The desktop engine adapter explicitly handles the history boot arguments. Fork uses the canonical
session-store implementation, closes its temporary catalog client, and then reopens the child
through the shared backend's ownership-controlled resume handler. Resume uses the same handler for
the original identity. A private, authenticated loopback connection performs only that one request.
The native host waits for verified replay and operation acknowledgement before exposing its engine
transport. Startup errors become session errors; no blank-conversation fallback is used. Legacy
resume acknowledgements omit requestId, so they are accepted only on this dedicated single-request
connection. Explicitly foreign request IDs are ignored. Binary credentials stay in the native host.

The focused standard and companion native flows passed on this package, with checksum verification
and final results after owned cleanup. Each exercised cancellation without creating a tab, fork
with a different actual engine identity and an unchanged parent journal, and resume with the exact
original identity and retained messages visible in chat. A second resume was refused without an
engine transport or changes to the source journal. Engine event journals contained no new desktop
user-message frames from opening either conversation. Both operations use current project files;
they do not materialize historical workspace snapshots.

The first native attempt exposed a missing compatibility path for uncorrelated resume replies and
timed out waiting for readiness; the adapter now handles that legacy response shape. A subsequent
attempt reached the restored chat but the test expected only the first sentence of a longer linked
message as an exact text match. The locator was corrected while retaining the transcript assertion.
The complete desktop suite passed 231 tests across 49 files, including private-connection controls
for foreign replies, missing replay and ownership failure. All 17 Rust tests passed, desktop
typechecking passed 158 source files, and targeted Biome/Rust formatting checks passed. The backend
dependency closure, standalone engine and Tauri release executable were rebuilt.

This fixture has no configured model provider: restored agent identity, history, draft separation
and writer exclusion are verified, but a newly submitted model turn after resume/fork was not run.
The forced companion scope uses the current bundled engine; real older-host rejection is covered
by the version-boundary test rather than an installed-old-binary native scenario. Full native
certification, coverage, hosted CI and release publication were not run. The immutable probe package
does not update the installed application or the portable latest pointer.

## Cross-session retained-text search (2026-10-27)

Portable `4cd69245f32e-67fc1959e29e` adds a collapsed Search across conversations workspace to
project Session history. Searching is explicit and reads the selected latest 100/200/500-record
window independently of summary/provider/outcome filters. It reports progress, matching conversation
and message counts, and unreadable records. Results contain at most three plain-text excerpts per
conversation. Each selected result opens the matching retained message with the same query and
role filter, after verifying the transcript revision. Normal summary selection clears that search.

The shared `sessions.list` read path accepts an optional contentSearch payload. Each request reads
at most five project-owned journals sequentially. Continuation requires a revision of the candidate
identities, query, role and window; catalog changes refuse a mixed continuation. Stop invalidates
pending UI results and prevents further batches, while the current server read batch may finish.
No model turn, resume, writer acquisition or binary-attachment transfer is involved. Search uses
the canonical retained-message projection, rather than matching superseded raw journal events.
Different journals can change between batches: this is not a project-wide transactional snapshot.

The standard and companion native history scopes exercised six additional persisted conversations
and the original multimodal/long-text fixture across multiple read batches. Search stopped cleanly
without a late response replacing its stopped state. A shared term found all six archives; an image
base64 term found none, and the user-role filter excluded an assistant-only match beyond the normal
text excerpt. Selecting that result opened the correct message. A deliberate journal append then
made the same saved result stale: reopening refused it, and explicit refresh read the current
transcript. Another project returned no matching archives. Reading retained the zero-conversation
desktop registry until the later explicit draft/resume/fork scenarios. The companion scope also
checked the expanded search at 800 px without screen or document overflow. Screenshots were
captured for visual inspection. Existing history, rename, draft reuse, resume/fork and duplicate
writer refusal checks remained in the native scope.

Disk-backed backend tests cover stable continuation, changed query/catalog refusal, unreadable
records, role controls, deep-text excerpts, excluded image bytes and replaced history, exact match
counts and the three-excerpt cap. The complete desktop suite passed 231 tests across 49 files;
nine focused backend suites passed 98 tests. Desktop/server typechecks passed 159/312 source files,
and targeted Biome checks passed without warnings. The backend dependency closure, standalone
engine and Tauri release executable were rebuilt. Rust product source was unchanged in this round.

Search beyond the latest 500 records, full-text indexing, deeper catalog paging and durable search
preferences remain open. Loading an individual very large journal is not interruptible through
this API, and compressed/large-history acceptance was not added. These focused scopes do not
replace full native certification, coverage, hosted CI, external-provider acceptance or release
publication. The immutable probe package leaves the installed application and latest pointer alone.

## Profile model visibility and favorites (2026-10-27)

Portable `b767f08989ba-67fc1959e29e` passed the focused native `--models` scope, including the new
profile Model visibility workspace and the existing model-definition/key lifecycle scenarios.
The Tauri release executable and frontend were rebuilt; the unchanged bundled engine from the
previous round was reused. No dependency or installed-application update was performed.

The workspace opens without a conversation and lists saved-provider catalogs with disabled entries
included. Search and enabled/disabled/favorite filters leave model definitions intact. Exclusion
changes use the parent profile draft and explicit Save settings flow. A review lists affected
favorite, default fallback and named fallback-profile references before disabling a model. Bare
routing references are removed only for their default provider; other provider references and
explicit role overrides remain. Enabling reviews matching exclusion rules and explains the wider
effect of removing a bare model rule. Removed favorites/fallback references are not automatically
recreated. Persisted exclusion rules remain editable when their models are absent from the catalog.

The real native flow cancelled an exclusion, applied another only to the draft, and verified that
the engine catalog stayed unchanged until Save. After saving, ordinary provider.models reads
excluded the model while includeDisabled retained it for administration. Disk configuration and a
fresh settings mount retained the exclusion. A concurrent peer edit refused a stale enable write
without losing the peer's rule. Reload/review then enabled the model while preserving unrelated
rules. Favorite persistence and discarded orphan-rule removal passed. Settings and catalog reads
kept the desktop conversation count at zero. The 800 px document overflow check passed and
screenshots were inspected; input/select styling was aligned with the desktop theme before the
final package rerun. Final native results were written after successful owned cleanup.

Session model controls filter disabled providers/models and rank favorites from their own runtime
preferences. The browser-only reference matcher is tested against the engine's canonical grammar,
including bare, qualified, spaced and slash-containing model IDs. Exclusion wins over favorite
ranking, and source catalog order is preserved. The complete desktop suite passed 235 tests across
50 files; all 17 Rust tests passed, desktop typechecking passed 161 source files and targeted Biome
checks passed without warnings. Rust and backend product source were unchanged in this round.

Separate running engines do not yet receive automatic policy synchronization; this workspace
changes profile defaults and does not switch an existing session's model. Composer ranking and
exclusion were covered by focused logic tests, not a new native chat-picker interaction in this
round. Provider-wide visibility editing, bulk model actions, external-provider policy acceptance,
atomic compare-and-swap saves and complete settings parity remain open. The native flow verifies
read-before-write conflict refusal and readback, not an atomic cross-process transaction. Full
native/companion certification, coverage, hosted CI and release publication were not run.

## Subscription authentication UI and attempt ownership (2026-10-27)

Portable `0c1554b5f6ad-e968137cc424` adds a registry-driven subscription authentication workspace
to provider settings. It supports reviewed default/new named connection targets, reconnecting
saved subscription accounts, browser and device-code presentation, explicit external-browser
opening, transient password-style callback/code paste, cancellation and saved-credential readback.
OAuth credential entries show their authentication method and optional expiry and use the existing
verified local key-removal workflow. Local removal does not revoke provider-side browser sessions
or tokens. Existing sessions are not switched automatically after authentication.

The provider route now correlates OAuth list/status responses. Optional attempt identities bind
desktop start/code/cancel requests to one login, including background completion statuses. Stale
code and cancellation requests cannot complete or close a replacement attempt. Legacy clients
without these fields retain their prior protocol behavior. The desktop ignores foreign/old
same-service attempts, freezes terminal states, fences overlapping action completions, cancels its
owned attempt when the panel detaches, and clears manual input on submission/cancellation. The
opaque attempt-id validator was tightened after a test showed that the generic config-key grammar
accepted a path-shaped identity. Saved-provider projections expose only method/expiry metadata in
addition to their existing masked keys; access and refresh tokens remain excluded.

The focused native models scope passed with the rebuilt dependency closure, standalone engine and
Tauri release frontend. It used the real built-in ChatGPT authorization flow only to create a local
PKCE/loopback interaction: no sign-in website was opened, callback code submitted, token exchange
performed or live account authenticated. Registry discovery, alias collision refusal, review/cancel,
browser-ready state, stale cancellation refusal, manual-input clearing and panel-detach listener
cancellation passed without creating a conversation or saved test account. Existing model
visibility, custom definitions, key lifecycle and diagnostics checks remained in the scope.
Screenshots were captured for visual review, including the expanded sign-in view at 800 px.

Production-route backend tests inject a controlled authentication strategy at the external-auth
boundary. They verify successful manual completion into the selected named account, request/attempt
correlation, stale code/cancel refusal, owned cancellation, malformed-id refusal and token-free
credential metadata. The existing cancellation/persistence and provider-route/projection suites
also pass. The complete desktop suite passed 237 tests across 51 files; four focused backend suites
passed 78 tests. Desktop/server typechecks passed 163/312 source files and targeted Biome checks
passed without warnings. Rust product source was unchanged.

Live browser/device authentication, automatic refresh, successful native account readback and
OAuth refresh-token encryption acceptance still need real-account or dedicated local-provider
fixtures. Device-code rendering and remote authentication were not exercised by the native browser
startup scenario. Pending authentication is not restored after a renderer/process crash; cancellation
does not roll back a credential write already committed. The protocol has no provider-side revoke
operation. Full vault lifecycle, companion/full-native certification, full coverage, hosted CI and
release gates remain open. This immutable probe does not replace the installed application or
portable latest pointer.

## Provider-wide visibility and hosted catalog filtering (2026-10-27)

Portable `706943207f19-1c2f4c54a480` passed the focused native models scope with a dedicated
provider-level control inside Model visibility. The reviewed action changes only disabledProviders
in the profile draft. It retains credentials, definitions, favorites, fallback chains and individual
model exclusions. Enabling removes every case/whitespace-equivalent exclusion for that provider;
existing model rules still apply. Unavailable/deleted provider rules remain explicitly editable.
Enabled/disabled catalog filters now account for both provider-wide and individual exclusions.

The native proof cancelled a provider review, applied a draft without changing saved preferences,
then saved and verified ordinary catalog exclusion, complete administrative reads, disk persistence
and a fresh settings mount. The saved connection, favorites and both default/named fallback chains
remained identical. A concurrent provider-rule edit refused an old local enable operation and kept
the peer rule. After reload/review, enabling preserved that unrelated rule. Repeated provider
disable/enable retained a separately configured model exclusion; clearing that model rule restored
its catalog entry. An orphaned provider rule was removed through the UI and saved. The existing
model visibility, OAuth startup/cancel, custom-definition, key-management and diagnostics flows
also passed without conversation creation. Final results were written after successful owned cleanup.

A backend regression was reproduced before patching: hosted ACP catalogs returned their models
even when disabledProviders excluded ACP. The enabled control passed, but the exclusion assertion
failed with the actual hosted descriptor instead of an empty list. The hosted early-return branch
now applies the same provider/model exclusion predicate as saved catalogs, while includeDisabled
retains the complete administrative view. The unchanged assertions then passed for provider and
model exclusions, alongside saved-provider precedence controls.

Three focused backend suites passed 76 tests. The complete desktop suite passed 239 tests across
51 files; desktop/server typechecks passed 164/312 source files and targeted Biome checks passed
without warnings. The backend dependency closure, standalone engine and Tauri release executable
were rebuilt. Screenshots were inspected, and the existing 800 px visibility checks remained in
the native scope. Rust product source was unchanged.

Automatic propagation to separate running engines, native chat-picker policy refresh, live provider
execution acceptance and atomic cross-process preference transactions remain open. This control is
configuration exclusion, not credential deletion or an access-control boundary. Focused models
acceptance does not establish the complete native/companion matrix, full coverage, hosted CI or
release certification. The immutable probe leaves the installed application and latest pointer alone.

## Current-profile session choices and durable file workflows (2026-10-27)

The open conversation model picker now reads the current profile service's saved connections,
provider catalog and visibility/favorite policy. It refreshes policy while open and checks the
latest exclusions again before an explicit session model switch. Only these choice-policy fields
are projected; a profile preference frame must not replace session effort, identity or draft text.
Provider/model catalog requests have correlated replies and stale-selection guards. A reducer
regression first failed when a session preference frame erased preceding shared policy in one
batch; the unchanged assertion passed after merging partial preference updates. The actual native
picker initially timed out because providers.list did not echo its request identity; that route
now correlates provider.catalog and failure acknowledgements.

Portable `46472ee45709-9b6bb0afa2fc` passed the complete composer scope. Portable
`94776c39279c-9b6bb0afa2fc` passed the same scope using a companion session host. The actual profile
fixture changed favorites and model/provider exclusions while the picker was open, verified
ordering and re-enabling, and explicitly switched a temporary model and the original model back.
Session effort, draft and identity were retained. No additional conversation or human user-message
frame was created by these settings operations. Both scoped runs also passed ordinary composer,
BTW, queue/reload/drain, stop/steer, refinement, prompt resources, context controls, binary image/PDF
transport, approvals and next-step submission. A queue-after-reload test now waits for the current
panel to be expanded before asserting the retained attachment action; it still asserts real media
delivery and an unchanged provider-call count while the current turn is held.

Unsaved file text now persists in revision-checked per-file records in the native project registry.
The metadata-only recovery list exposes up to 500 recent records; opening one loads its content and
original disk baseline. Missing or no-longer-text source files do not erase recovery content.
Clean/save/discard operations retain revision tombstones. Before a disk save or explicit discard,
pending local writes drain and the stored draft revision is checked. Competing windows receive
an explicit local/stored comparison, with a fresh comparison after a stale resolution attempt.
This check does not make the subsequent project-file write an atomic cross-process transaction.
The existing 2 MiB native form limit includes both edited text and the original baseline.

An actual native navigation assertion failed when moving from Files to Memory and back lost the
open editor. Window-local file tabs now retain their existing draft controller and revision baseline
across project-tool remounts, while other windows still use independent revision ownership.
Portable `10d81a539441-0b72a5a5d912` passed the focused native files scope, including the unchanged
navigation assertion, durable recovery after renderer reload, a real peer write to the SQLite
draft, side-by-side comparison, explicit stored-version recovery, real disk writes/external-change
refusal, rename/move/delete and unified/split Git review with staging. No conversation was created.
The recovery/comparison screenshots were inspected, including the 800 px comparison layout.

The same files scope exercised engine-owned literal UTF-8 content search: actual source text,
folder and case controls, a rejected parent-directory scope, selected-source-line navigation,
and a real 205-line fixture producing 200 visible results with an explicit partial-result notice.
The 800 px search layout was inspected. The engine searches saved text rather than unsaved drafts,
returns bounded line previews instead of full file contents, honors the explorer's root ignore and
hidden/build/dependency policy, skips symbolic links and reports omissions. Limits are 1 MiB per
file, 32 MiB read, 5,000 scanned files, 20,000 directory entries and five seconds. These limits are
not a large-repository completeness or performance certification.

The wider native run also exposed a genuine number-preservation defect: a fractional instruction
revision changed by one floating-point bit through the Rust client. A real loopback Client.call
regression with an integer control failed before enabling serde_json's float_roundtrip feature and
passed afterward. The pinned version remains 1.0.154; its current registry version and supported
[feature list](https://docs.rs/crate/serde_json/latest/features) were checked before the change.
The full Rust suite passed 19 tests. The exact native timestamp assertion was retained, and the
focused settings scope passed instruction save/stale-refusal/reload, actual tool configuration and
availability windows. Cleanup now avoids treating an already-enabled tool's idempotent refusal as
a failed product operation.

The complete desktop suite passed 245 tests across 53 files with --no-fsModuleCache. Three focused
provider suites passed 77 tests; three file-content/routing suites passed five tests against real
temporary files, including scope/ignore boundaries, literal matching, link escape refusal,
oversized/binary omissions and result limits. Desktop/server/protocol typechecks passed
168/313/29 source files. Targeted Biome checks passed. A direct desktop-suite retry exhausted the
parent environment's memory; the owned 12 GiB QA job then passed. The backend dependency closure,
standalone engine and Tauri executable were rebuilt into an immutable portable probe. Installed
binaries and the portable latest pointer were not replaced. Full native-matrix completion,
external-provider quality, full coverage, hosted CI and signed release certification remain separate.

The default complete standard native suite subsequently passed on
`10d81a539441-0b72a5a5d912`, with verified copied checksums and Bun/Node absent from PATH. It covered
the project workspaces, settings and file/search cases above, three concurrent PTYs, renderer and
application restart, multi-project/session ownership, the full composer/media/approval flow,
canonical appearance, actual local-provider execution, saved-key use by a new engine process,
Code Assist and task dispatch. This is standard-host local acceptance; a complete companion-host
matrix, external provider acceptance and release certification are still distinct gates.

## Topic-boundary choice through refinement (2026-10-27)

Portable `839c1e1bdeab-0b72a5a5d912` passed the complete scoped composer suite on both standard and
companion hosts. It now includes the actual canonical topic advisor. The desktop asks only for
idle normal submissions on a supporting engine after five visible user turns; the engine retains
its own history-size, explicit-continuation, overlap and classifier gates. Advice failure continues
without inventing a fresh boundary. Cancel keeps the unsent text; edits made during the check
require a fresh explicit submission. Queue, active BTW and steering never reset the context.

The native fixture supplied real user turns, exercised advice without a human-send frame, cancelled
and verified the unchanged draft, then sent an explicit same-context choice. A fresh-context choice
opened normal refinement, created no human turn before approval, and retained its flag through
Original approval. The actual next provider request contained the canonical context_boundary marker
and excluded the previous topic's user text, while earlier visible chat and native session identities
remained intact. Both normal and 800 px topic dialogs were inspected. The ordinary queue/refinement,
resource/context, image/PDF, approval and next-step cases also passed after this scenario.

The desktop suite passed 246 tests across 53 files, including delivery acceptance with original
refinement metadata and explicit refusal of fresh-context requests on unsupported, active, queued
or steering paths. Desktop typecheck passed 168 files and targeted Biome checks passed. No engine
or dependency upgrade was required for this feature. Classification used the isolated authenticated
provider fixture; it does not establish external-model recommendation quality, full companion
project-workspace coverage, full coverage, hosted CI or release certification.

## Session-owned agent model plans (2026-10-27)

The advanced composer menu now opens an Agent model plan editor for the owning conversation.
It edits the canonical enabled/lock/followSessionModel/slots/roles preference through the session
engine. The concrete-model picker reuses the current-profile policy/catalog workflow with a local
selection callback; it never sends model.switch while editing a lane. Named tier and fallback
references, labels and nested reasoning settings are retained. Removing configured lanes requires
an explicit draft confirmation. Role overrides, label/runtime metadata and disabled/following pins
are preserved rather than replaced by a minimal provider/model object.

The editor keeps a saved baseline, refuses a competing whole-plan write, verifies full normalized
readback and offers explicit keep/discard/reload choices. The engine journals accepted plans with
the conversation. Profile settings are not used to store a conversation's lanes. Existing active
workers do not switch model merely because the future plan changes. Current subagent/companion
permission is reported independently; changing a model plan grants no spawn permission.

Portable `bc017a8deafb-0b72a5a5d912` passed the complete standard-host composer scope including this
new scenario. The native proof seeded real lane/role preferences, edited reasoning, selected a
current-profile lane model, checked that nothing changed before Save, and verified the saved
provider/model plus retained labels/runtime/roles. Following retained the pins; reducing configured
lanes required review. A competing plan update was refused without losing the local edit. Explicit
reload and renderer reload recovered the stored plan and preserved the independently persisted chat
draft. Profile config bytes and the active chat model stayed unchanged. No human message frame or
additional native session was created by plan management. Actual worker execution and cross-session
worker assignment are separate acceptance cases, not inferred from preference readback.

Portable `bf29d92921e5-0b72a5a5d912` passed the complete companion-host composer scope, including
the same plan scenario, topic/refinement flow, resources/context, binary attachments, approvals and
next steps. Its plan, file-recovery comparison and content-search dialogs use viewport-bounded native
dialog geometry. The plan's normal and 800 px vertical bounds were measured and passed; screenshots
were inspected, including its visible save bar. The complete desktop suite passed 248 tests across
54 files, desktop typecheck passed 170 source files, and targeted Biome checks passed.

Two earlier parallel native runs lost their WebView target before completing; their cause was not
established and they are not counted as passes. Serialized standard and companion retries passed.
The harness now records UI process exit/signal and browser connection state on failure. This does
not establish a parallel stress gate. Unsaved plan-editor recovery, atomic cross-process plan writes,
actual worker-routing execution, full companion project coverage and release certification remain open.

## Project Agent Roster (2026-10-27)

Portable `3ecda931611d-8b27c071046d` passed the dedicated `--roster` scope in a real
Tauri/WebView2 window with the bundled engine and portable checksum verification. The scenario
created custom roles in two isolated projects, edited/read back typed runtime policy, selected
models without switching a conversation, preserved unrelated peer budget edits and refused
same-field conflicts. It recovered window-local runtime drafts, saved identity Markdown exactly
on disk, reviewed a competing identity update and retained malformed configuration until explicit
file repair. Profile config bytes remained unchanged by role edits.

The same native scenario taught three structured directives, captured another from agent output,
paused/resumed learning without removing its buffer, verified project/role draft isolation, pinned
a skill, saved its addendum and resolved a custom role inheriting another custom role. The React
Flow graph used two actual base-role edges. Dark/light screenshots and an 800 px overflow check
passed. An authenticated local provider performed real headless consolidation; all four consumed
directives were archived exactly, the active buffer became empty and consolidated knowledge was
read back and explicitly cleared. Typed single-role/all-role resets stayed inside the fixture
projects and retained unrelated source files. No native conversation was created; no renderer
errors or extra frontend pages were observed.

The native run caught a document verification mismatch caused by canonical boundary trimming;
verification now follows loader normalization while the test separately asserts exact disk bytes.
An initial test incorrectly treated consolidation `sourceEntryCount` as consumed-entry count. That
field intentionally records the buffer after pruning for freshness checks; the UI now labels it
accordingly, and the native proof checks the original four-entry count, exact archive and empty
remaining buffer separately. Earlier failing attempts are not passes.

Backend regressions separately reproduced raw-versus-resolved protected-role tool/budget counts
and legacy-versus-structured directive counts, then passed after canonical resolver/parser fixes.
The three roster server suites passed 33 tests; the complete desktop suite passed 250 tests across
55 files. Desktop typecheck passed 175 source files, server typecheck passed 313 files, Rust tests
passed 19 tests and targeted Biome checks passed. Unsaved secondary forms persist within a window,
not across application restart. Cross-process writes are preflight checked rather than atomic.
Actual worker execution, live fleet topology, knowledge-checklist editing, full companion roster
coverage, full coverage, hosted CI and release certification remain unverified.

## Automation management and evidence (2026-10-27)

Portable `f2ef747dcce9-8b27c071046d` passed the first dedicated native `--automation` management
scope. Portable `47da535684d4-8b27c071046d` passed the expanded scope with the bundled engine,
checksums verified and no Bun/Node dependency in the launched application's PATH. Real Tauri UI
actions reviewed a canonical template, chose a profile model without changing profile config,
authored a reusable environment, refused an invalid cache path, preserved the form on close,
and applied it to the local job draft without creating a stored job. Setup argv, service health
checks and environment-name references, caches, ports and deadlines were saved and read back
through the real project management API. Credential references, GitHub event filters and
verification commands/deadlines survived the same round trip. Preview exposed missing references
without launching a worker or model request.

Two job drafts and two projects retained independent window-local edits. Dirty jobs could not
queue their older saved revision or toggle its enabled state. A competing server revision was
refused without losing the local draft; explicit reload recovered the actual saved revision.
The same scenario enabled a job, queued it with the worker offline, cancelled it through the
actual API and inspected its honest missing-result state. Missing artifacts were readable errors.
A malformed verification artifact was refused without crashing the renderer. Presentation-only
fixture files then exercised failed-check identity/duration/exit status and an explicitly unverified
environment receipt with setup/cache/loopback-port details. These files are rendering fixtures,
not Docker execution evidence. The cancelled run could inspect publication state but could not
prepare or publish a plan. No native conversation or external frontend page was created.

The complete desktop suite passed 254 tests across 57 files; desktop typecheck passed 181 source
files and targeted Biome checks passed. The native scenario includes light/dark screenshots and
an 800 px environment-dialog bounds/overflow check; screenshots were inspected. Actual Docker
execution, vault resolution inside a worker, real GitHub webhook delivery, successful PR plan
preparation/publication/update/CI/follow-up, restart durability of these secondary forms and full
release certification are NOT RUN. Publication controls use the canonical evidence/fingerprint
gates and an explicit in-app review; their presence does not establish successful external execution.

## Broader native baseline and fixture traffic ownership (2026-10-27)

Portable `22b61c4d9b75-8b27c071046d` passed the complete default standard-host native suite,
including project workspaces, settings/provider/model management, files/draft/search/review, Atlas,
Chronicle, skills, concurrent PTYs/restart, themes, cross-window draft conflicts, conversation and
composer/model plans/topic choice/resources, attachments, approvals, next steps, Code Assist and
actual isolated task dispatch. This is a local native baseline, not full release certification.
Automations were split into a lazy route: the main project chunk decreased from 512.52 kB to
464.71 kB; the dedicated automation chunk was 48.75 kB in this build.

An earlier full run on `47da535684d4-8b27c071046d` failed an attachment assertion because its
fixture-wide streaming-call count increased during a held media turn. Its retained transcript
showed the media still queued, no early human turn and an independently registered Kanban
supervisor; that attempt did not retain request metadata establishing the additional call's exact
origin. The stricter fixture-wide counter passed on the subsequent complete `22b...` run.
A separate real-loopback HTTP regression then reproduced the counter's inability to distinguish
unrelated streaming project work from tagged composer traffic (RED 2 versus 1, then GREEN).
Attachment checks now use the fixture's literal instruction markers while retaining exact
no-extra-call assertions, plus an explicit no-early-human-turn assertion. Failure artifacts now
record model/stream/refiner/topic/marker metadata without prompt bodies or media payloads.
This does not establish a parallel stress gate. One overlapping automation retry was stopped
by terminating only its exact owned QA runner and is not counted as a pass.

## Profile MCP resources and prompts (2026-10-27)

Portable `81172a2689af-114df4db694e` passed the dedicated `--mcp` native scope with the actual
bundled engine and portable checksum verification. Before any project/session existed, the UI
saved a disabled loopback HTTP MCP connection with an explicit private-network grant, verified its
stored transport/policy, enabled it, completed real JSON-RPC initialization and displayed its actual
tool count. Catalog opening and metadata selection performed no resource read. Explicit reads
resolved a resource and concrete template URI; a server error returned immediately through the
correlated operation. Required/optional prompt arguments reached the server and the resolved text
appeared with role/source labels. Closing reviewed inputs preserved them until explicit discard.
The scenario checked 800 px dialog bounds/overflow, inspected screenshots and removed the fixture
connection. There were zero projects and zero desktop sessions throughout that workflow.

The same native scenario first reproduced a real remote-connection defect: the UI omitted transport,
so the engine tried stdio and failed with `MCP stdio transport requires "command"`. Remote and local
forms now send `streamable-http` and `stdio` explicitly. Canonical server tool lists contain names,
not description objects; the desktop now preserves/counts those names instead of dropping them.
Server errors and untrusted annotation hints have readable presentation.

Two backend tests separately reproduced missing request IDs on selected MCP content and content
errors while the catalog control passed; after the narrow dispatcher correction, the four relevant
MCP/correlation suites passed 59 tests. The desktop suite passed 255 tests across 58 files and its
typecheck passed 182 source files; targeted Biome checks passed. Real external MCP OAuth,
binary content viewing/download, deep catalogs and first-class chat insertion remain
open. Text-only copy explicitly marks omitted non-text blocks; content is never sent as a user
message merely by browsing or resolving it.

## MCP connection edits and session tasks (2026-10-28)

Portable `ac9fbf84af09-114df4db694e` passed expanded native `--mcp` acceptance. The connection
editor saved a description while retaining a peer's endpoint update and exact hidden fixture
environment/header values, permissions and private-network policy. A competing description was
refused with the local draft retained until explicit reload. The existing content success/error,
compact and theme checks passed with zero projects/sessions in the profile workflow. This does
not cover OAuth or secret administration.

Portable `30fc040aa455-326645085c45` passed the initial native `--mcp-tasks` scope. A real modern
HTTP MCP peer received one tool invocation following the actual session permission review.
The desktop listed its local receipt, hid the remote task ID, prevented duplicate observation,
isolated a second session, preserved owner identity over UI reload, and requested cancellation
only after review. The peer received exactly one cancellation and the engine collected its final
cancelled state without replaying the tool. An expanded run on the same portable passed a real
JSON-RPC polling-error case: the receipt remained undelivered, its observer lease released, and
the UI requested observation recovery through the canonical permission gate. The original remote
result was collected with exactly two total tool invocations for two tasks, rather than replaying
either tool. The compact screenshot was inspected. No seeded task journal or WebUI frontend was
used. An intervening test retry reloaded before the
debounced native layout persisted its selected owner and restored the other session; the proof
now awaits actual persisted owner selection before reload, rather than relying on click timing.

Portable `c86e84d3c467-ed44fc062628` passed the expanded task scope including native elicitation.
This first failed on the real motor with `MCP interaction requests an unsupported or unadvertised
client capability`: the standalone backend never installed an elicitation handler. Its registry
now uses the canonical form adapter with the invoking run's requester, without a pre-context
root fallback. A durable construction/wiring assertion failed before this fix and passed after.
The native UI displayed Needs input, returned to the owning conversation's real question form,
submitted the branch value, observed exactly one actual `tasks/update`, and collected the final
result. Three scenarios caused exactly three total `tools/call` requests. The question screenshot
was inspected. Four covering backend bootstrap suites passed 30 tests; six MCP suites passed 81.
The current desktop suite passed 259 tests across 60 files and typecheck passed 187 source files.

The same portable passed expanded `--mcp` acceptance, including the profile-only connection and
content cases followed by a dedicated native composer session. Catalog browsing made no resource
read. Explicit resource and prompt resolution then appended source-attributed text to an existing
draft without replacing its prefix, creating a human turn or invoking a remote tool. Prompt role
labels remained ordinary draft text. UI reload retained both selections through the actual native
draft store. The normal submit controls remain responsible for sending, refinement and delivery.
Two content-projection tests cover wrong-source refusal, embedded text, binary omission labels,
binary-only refusal and the UTF-8 256 KiB selection limit. Binary attachment insertion is not
implemented by this text workflow.

The native proof exposed real root session IDs in `YYYY-MM-DD/sess_...` form being rejected by
MCP task handler/subscription validation. Both valid-owner cases failed before the correction;
shared validation now accepts a single safe date/session separator while retaining exact owner
resolution and rejecting traversal, encoded separators, backslashes and extra path segments.
The two handler/subscription suites passed 22 tests. Desktop tests passed 257 across 59 files;
desktop typecheck passed 185 source files and server typecheck passed 314.

An accidental root `typecheck` also invoked the root build while an engine build was running;
the overlapping engine output was discarded. Root typecheck failed with seven errors in two CLI
test files outside this desktop scope (`bench-menu.test.ts` and
`wrongforge-leader-provider.test.ts`). No base comparison established when those errors began.
The roster handler's direct production dependency on the private workspace agent-catalog was
moved from devDependencies to dependencies without changing its version; frozen installation
passed. A subsequent serialized engine build and the native task proof passed. Full root
certification, hosted CI, release/install/signing gates and external services remain NOT RUN.

## Session-owned process inspection (2026-10-28)

Portable `40f15229bf7c-6982289680b8` passed the initial dedicated native `--processes` scope.
Portable `e25216eab549-9c37a37d752f` passed the expanded scope with styled theme controls and
operation-time process identity checking. The UI began with an empty owned registry and created
no process by opening it. An actual approved `bash` tool launched an isolated Windows background
command; the desktop displayed its command/PID/tool/start-time and background status and read
its registered log through `process.output`. Explicit refresh awaited the shell's first output;
the UI never claimed that an empty first read was a live output subscription. The line-count
choices follow the canonical endpoint's 200-line maximum.

A second real conversation could not see the first conversation's process. Keeping the reviewed
termination dialog open left that process running; confirming termination used `process.kill`,
waited for registry disappearance and separately verified the actual owned OS PID had exited.
Light/dark and 800 px screenshots were captured and inspected. The test used an absolute Windows
PowerShell path because the bundled acceptance environment deliberately removes development
runtime paths and therefore selects cmd when no PowerShell is discoverable. Earlier fixture
attempts without provider setup or with unresolved shell commands were setup failures, not native
passes. One premature overlapping runner produced no result and is also not counted as a pass.

Three actual-handler tests reproduced missing request IDs on list/output/termination replies;
the narrow route correlation change restored them. A separate regression reproduced termination
of a replacement PID despite a mismatched reviewed start time. Optional `expectedStartedAt` now
checks identity inside the canonical output/termination operation, preserving legacy requests
and existing permission/protected-process policy. Matching and replaced identities have durable
tests; the three process suites passed 24 tests, followed by a five-test rerun after fixture
isolation cleanup. Desktop tests passed 261 across 61 files, desktop typecheck passed 189 source
files and server typecheck passed 314. Batch termination, richer exit/history records, browser
preview controls, long-running stress and full release certification remain separate work.

An additional incorrectly scoped root test command was interrupted and is NOT a full-suite
result. Focused reruns identified stale content-search protocol counts and an incomplete container
stub in host-seam acceptance; the original protocol iteration and cross-host assertions are retained.
The two focused protocol/host suites subsequently passed nine tests. The protocol inventory now
asserts all 299 client and 310 server entries, including content search and task notifications.
The CLI's WebUI response-consumer guard passed with the desktop-only content-search reply
explicitly documented; it does not imply that the WebUI implements the native search workflow.

## Refreshed complete standard-host native baseline (2026-10-28)

Portable `e25216eab549-9c37a37d752f` passed the complete default standard-host native suite after
the MCP content/task and process changes. Its final result was written only after test cleanup
completed; the owned QA job exited zero. The bundled binaries/checksums were verified and the
launched app had no Bun/Node on PATH. The run covered project workspaces without conversations,
SAGE/candidates/doctor and separate vector status, Kanban, Atlas, Chronicle, settings/provider/model
management, profile visibility/OAuth fixture handling, files/search/drafts/Git review, skills,
three concurrent PTYs/restart, all canonical palette pairs and theme persistence, two-window draft
conflicts, chat/clarification, model/effort and session model plans, explicit topic boundaries,
BTW/queue/steer/refinement, prompt/context tools, actual image/PDF transfer and extraction,
approvals, next steps, Code Assist, actual task dispatch and saved-provider reuse by a new engine.
The separate process scope also passed this portable; MCP content/task scopes passed the earlier
`c86...` portable as recorded above. This is focused local native acceptance and a broader local
standard-host baseline, not complete WebUI parity, a fresh companion-host certification, full
coverage, hosted CI, external-service proof or release/signing certification.

## Project Live fleet (2026-10-28)

Portable `934a8f4e5bae-9c37a37d752f` passed the initial dedicated native `--fleet` scope.
Portable `39c20763ea1b-9c37a37d752f` passed expanded acceptance with verified native session names,
recent activity reading, subject/priority controls, and themed graph controls. The actual bundled
engine and portable checksums were verified. Before any human conversation existed, opening Live
fleet showed no conversation runtimes and created no conversation or worker. Three actual native
conversations in two projects then proved exact project filtering and private project-service
carrier exclusion. A real model turn supplied recorded leader activity; no fake registry entries
or fabricated agent relationships were inserted.

The list and React Flow graph showed real session membership. Native labels came from matching
live host identities to desktop session titles. The inspector read process/heartbeat and agent
counters, explicitly fetched the selected session's actual journal, and rendered its user and
assistant messages. Tool arguments/output have structured, expandable presentation; recent
activity is a bounded read rather than a claim of complete agent-scoped history. Selecting an
agent still labels the journal and mailbox controls as session-level operations.
The native journal fixture contains text messages; richer tool-event expansion needs separate
native acceptance beyond the reused structured viewer's existing coverage.

Keeping an instruction review closed sent no message and retained the session-owned draft.
Explicit confirmation produced one actual mailbox note with the reviewed subject and normal
priority; another session's mailbox contained no copy. A separately reviewed cooperative interrupt
produced its canonical control message. The UI verifies the hashed leader recipient and records
delivery receipts; these tests establish mailbox delivery, not execution, read acknowledgement or
successful interruption. Runtime identity is preflight checked, not atomically bound by this API.
Light/dark and 800 px screenshots were captured and inspected. The final test cleanup succeeded.

Desktop tests passed 265 across 62 files and typecheck passed 192 source files. Targeted Biome
checks and documentation links passed. Projection tests cover project path normalization, carrier
exclusion, disjoint graph IDs, canonical mailbox tags, malformed records, duplicate identities
and invalid counters; the duplicate/malformed case was observed failing before the guard.
The map explicitly caps rendered runtimes/agents and retains the complete loaded list. Large-fleet
performance, delegated-worker ancestry, agent-specific controls, council, side effects, restart
durability of operator drafts, interrupted-run outcome verification and a fresh full release matrix
remain open. No WebUI frontend was opened or imported.

## Session side-effect audit (2026-10-28)

Native bundled identity `628fa33912ab-5ab6516e4f88` passed the processes scope,
including the dedicated Side effects view under conversation Tools. Portable checksums were
verified. This is an isolated native QA artifact, not an installed application update or release.

A real approved background bash command produced its actual shell audit record. The inspector
showed recorded input and launch outcome; kind/search/sort controls, an empty second session,
and switching back to the owner were exercised. Clipboard instrumentation delegated to the real
clipboard API; the CSV success notice and written content were checked. The download test read
the actual newly created CSV file. Desktop and 800 px screenshots were inspected, including dark
mode; panel-width assertions cover long recorded input without horizontal overflow. The owned
fixture process was terminated and its OS PID was observed gone. No WebUI frontend was opened.

The new regression first failed on the real streaming executor path: background bash returned
its valid PID but never called the audit recorder. The executor closes the iterator on its final
event, so recording after that yield was unreachable. Moving the launch record before the final
yield made the same test pass; all 38 bash-spawn tests passed. The per-session introspection
regression also first failed on missing request correlation. The response now preserves the
request ID and reports retained-runtime totals plus explicit truncation for the latest 50 rows.
Both introspection suites passed all 16 tests, including ownership and count controls.

Desktop tests passed 267 tests across 63 files. Typecheck passed desktop 194, tools 372 and
webui-server 314 source files. Targeted Biome checks passed. The engine dependency build and
native Tauri build passed. Full repository certification and hosted CI were not run for this
increment. Counts describe retained runtime memory, not complete persisted journal coverage;
project-wide aggregation, persisted audit paging and richer outcome updates remain open.

The preceding Live fleet source was committed separately as `49887b138` (eight files). At the
user's explicit request, only that commit skipped the shared architecture report writer/staging
block; other applicable hook guards ran. The temporary hook was removed and `.githooks` restored.
The subsequent audit-screen increment remains uncommitted alongside preserved desktop work.

## Collapsible Code Atlas boundaries (2026-10-28)

Bundled native identity `a2087fc689cb-5ab6516e4f88` passed the focused `--atlas` scope.
Portable checksums were verified and native renderer errors were empty. The test indexed actual
fixture project files through the visible Index project control, without creating a desktop
conversation. The Subsystems view collapsed and expanded indexed groups, selected a real member
into the existing node inspector, and displayed the actual directed alpha-to-beta reference.
Search-to-empty and recovery, collapse-all, dark mode and an 800 px layout were exercised.
Desktop and compact screenshots were inspected. A group with more than 160 indexed files was
expanded under Smart scope, switched to All nodes to verify every canonical file was rendered,
and collapsed back to one container. This establishes the tested fixture, not large-codebase
performance certification.

Projection tests distinguish reverse references and relation kinds, count underlying records
separately from summed weights, exclude unavailable endpoints, recover internal references on
expansion and protect original/container identities from collisions. Current Atlas filters apply
before projection. Grouping uses indexed group labels; inferred communities and cross-scope paths
remain open. New arrow markers are opt-in, preserving other graph consumers' default rendering.

Desktop tests passed 269 tests across 64 files; typecheck passed 196 source files. Targeted Biome
checks and the Tauri release build passed. The attempted broad native standard run was interrupted
when its shared `.temp_files/desktop-v2-native` evidence folder disappeared. Its full result is
NOT VERIFIED; the successful focused run above was executed after recreating that folder. The
cause of the folder removal was not established. No full repository release check or hosted CI
was run, and the portable QA build does not update the installed application.

## Fleet and companion profile policy (2026-10-28)

Bundled native identity `666df9b61fde-5ab6516e4f88` passed `--fleet-policy` with verified
portable checksums and no native renderer errors. The seven controls cover concurrent agents,
shared fleet-chat detail, next-step prediction, nextsteps tool availability and the three
Memory/Explore/Skill Companion eligibility switches. The native settings workflow ran while the
registry contained zero projects and zero conversations; the general harness registered its
unrelated project fixtures only afterwards. No companion execution is inferred from these settings.

The real profile API and on-disk config agreed after explicit Save. The test verified a concurrency
of 64, five independent boolean edits, chat detail, draft retention across section navigation,
invalid fractional input refusal, draft discard, and reload persistence. A competing update to
concurrency 96 caused a stale editor's proposed 128 to be refused; the reload action recovered the
actual saved value. Companion toggles retained the seeded Explore probe ceiling of 600000 calls,
18000000 ms deadline and per-signal configuration, Skill enforce/candidate settings and unrelated
fleet lifecycle configuration. No UI cap of 50 was introduced.

Desktop tests passed 271 tests across 65 files; typecheck passed 198 source files. Targeted Biome
checks and the Tauri release build passed. Light/dark screenshots were inspected; the 800 px case
also asserted no document-level horizontal overflow. The profile read-before-write guard is not
an atomic cross-process transaction. Drafts still follow the existing in-process settings lifetime.
Advanced lifecycle/dispatch/probe editing, Brain, Shadow and remaining security/display policies
stay open. Full repository certification and hosted CI were not run for this increment. The
portable QA artifact does not update the installed application.

## Brain policy workspace (2026-10-28)

Bundled identity `b7551c8d266d-ca81789562d6` passed the focused `--brain-policy` native
scope. Portable checksums were verified and renderer errors were empty. The settings workflow
ran with zero registered projects and zero desktop conversations; unrelated general-harness
project fixtures were registered only afterwards. Brain configuration belongs to the profile
runtime used by this settings screen. No cross-runtime hot update or session decision history
is implied.

The form exposes risk/escalation, deterministic heuristics, single-model quality, decision cache,
monitor response, council thresholds and ledger/replay policy. Read-only evidence shows configured
model references/voters, resolved pool/seats/judge, rule conditions/actions and evidence paths.
Configured council enablement remains distinct from its effective state. Decision-cache counters
are runtime evidence and are excluded from draft conflict checks. Profile search finds Brain by
decision-cache terminology. Model-pool/voter/judge editing, richer monitor/trace controls and
origin-owned decision histories remain open.

The native test changed risk, cache enablement/lifetime/capacity, a heuristic, confidence,
monitor policy, council diversity, failure-denial threshold and replay content, then checked
canonical readback and on-disk configuration. Clearing the optional model timeout removed its
stored override. Existing monitor cooldown and deterministic rules survived the partial patch.
Drafts survived settings-section navigation. A competing risk change was refused by the stale
editor, explicit reload recovered it, and a page reload retained the stored values. Light/dark
and 800 px screenshots were inspected; the compact case checked document horizontal overflow.
These are configuration/persistence tests, not real-model council-quality or decision execution
acceptance. The read-before-write conflict check is not an atomic cross-process transaction;
drafts remain in-process rather than restart-durable.

A production-route regression first failed because Brain config responses omitted the request
ID. Per-request transport decoration now correlates get/set responses and invalid set payloads,
while retaining legacy untagged reads. The regression uses the actual BrainRuntime and observes
its persistence call. Four Brain server suites passed 34 tests. Desktop tests passed 273 tests
across 66 files. Typecheck passed desktop 201 and webui-server 314 source files. Targeted Biome,
engine dependency/compiled-engine build and Tauri release build passed. Full repository release
certification and hosted CI were not run. The portable QA build does not update the installed app.

## Brain model pool, council voters and judge (2026-10-28)

Bundled identity `e6f3a97e038b-30bac16cfbcb` passed the expanded `--brain-policy` scope
with verified portable checksums and no renderer errors. The profile-only workflow still ran
before any project or desktop conversation was registered. A real isolated loopback provider
supplied the saved model catalog; the test observed no additional completion requests while
editing settings. This proves configuration behavior, not council voting quality or execution.

The native editor selected a catalog model, entered a custom namespaced model, reordered the
pool and saved round-robin strategy. It configured a security-lens voter with weight 2.5 and
explicit false veto, a second voter with inherited provider/lens/weight/veto, and an explicit
judge. A simultaneous quorum edit survived the same council patch. Canonical replies and raw
on-disk values matched, and a UI reload retained explicit versus inherited veto. A competing
model-pool change was refused by the stale editor; reload recovered it. Clearing pool, voters
and judge returned them to runtime/pool inheritance. A blank new voter could not be saved.
Desktop/800 px screenshots were inspected and a dark capture was taken. Target arrays use an
ordered, indivisible read-before-write conflict boundary; this is not an atomic cross-process
compare-and-swap. In-process draft retention and restart-durable drafts remain separate.

The first native disk assertion exposed compact string storage for unambiguous references.
Inspection then found a real ambiguity: an inherited-provider model named `org/model` was also
compacted to a string and became provider `org`, model `model` after a new runtime boot. A
permanent regression reproduced this on the actual BrainRuntime persistence/restart path while
an ordinary qualified-reference control passed. The serializer now uses compact strings only
when parsing them returns the identical provider/model pair; ambiguous entries remain objects.
The unchanged reproduction passed after the fix, including pool, voter and judge identities.
Unambiguous persisted references retain their existing string format.

Desktop tests passed 276 tests across 67 files. Two focused core suites passed 40 tests.
Typecheck passed desktop 203 and core 633 source files. Targeted Biome, engine dependency and
compiled-engine build, and Tauri release build passed. Full repository release certification
and hosted CI were not run. The portable QA artifact does not update the installed application.
Advanced derived-seat overrides, monitor/trace controls, origin-owned decision inspection and
real provider/council outcome acceptance remain open.

## Brain monitor and replay-trace configuration (2026-10-28)

Bundled identity `2a8df69f7224-12f87dc13cdd` passed the expanded `--brain-policy` native
scope, including prior model/council workflows. Portable checksums were verified and renderer
errors were empty. The profile settings tests ran before project/conversation registration.
No additional model completions were recorded during monitor/trace configuration.

Controls cover each of the four monitor signals, eight failure/storm/stall/churn/cooldown
thresholds or windows, and a newline-based replacement list of file-edit tool names. The patch
builder now handles nested field paths. Because the canonical monitor API replaces its signals
field, the UI preserves the complete latest signal map before applying reviewed edits. Unit
coverage retains an unrecognized signal and an independent concurrent signal edit. The native
case changed two signals while preserving the other saved/independently updated switches.
A competing edit to the same failure threshold was refused and explicit reload recovered it.

Replay configuration now exposes JSONL destination and actual open-record capacity. The runtime
snapshot publishes maxOpenRecords additively, allowing a preconfigured capacity of 777 to appear
without a guessed UI default. The native case saved capacity 512 and an owned test destination,
verified canonical/on-disk readback and UI reload, and cleared the destination back to automatic
selection. Clearing the edit-tool list persisted an explicit empty list; it does not mean inherit.
An invalid zero trace capacity did not persist. Edited monitor numbers remain explicit overrides;
individual inherited-default reset controls remain open rather than sending unsupported nulls.

Brain group shortcuts were exercised by jumping to the Runtime monitor heading, and global
settings search found Brain via stall terminology. Desktop/800 px screenshots were inspected;
dark mode was also captured. These tests establish configuration and persistence, not actual
monitor intervention outcomes, trace-file output/permission handling or real-model council
quality. Read-before-write checks are not atomic cross-process transactions.

Desktop tests passed 279 tests across 67 files; two focused core suites passed 41 tests.
Typecheck passed desktop 204 and core 633 source files. Targeted Biome, compiled engine/dependency
build and Tauri release build passed. Full repository release certification and hosted CI were
not run. The isolated portable QA artifact does not update the installed application.

## Execution confirmation policy (2026-10-28)

Bundled native identity `d92d0707aef0-12f87dc13cdd` passed `--execution-policy` with
verified portable checksums and no renderer errors. The isolated profile settings workflow ran
with zero projects and zero desktop conversations; unrelated harness fixtures were registered
later. No destructive operations or model completions were invoked by this settings test.

Standard, YOLO and YOLO+ are one explicit mode choice backed by the two canonical flags. The
nine destructive-operation preferences match core's category list; tests also match the locked
trusted-state and credential categories. Locked toggles remain enabled/read-only under normal
YOLO. YOLO+ text explicitly identifies that its bypass includes those categories; the stored
normal-YOLO map is retained rather than falsely shown as active protection. Standard mode follows
configured permission rules rather than claiming every tool always prompts.

The real native test saved and read back all three modes, checked raw profile config, reloaded
YOLO+, and confirmed that returning to Standard cleared both mode flags. A local publish-category
edit preserved an independent Git-history-category update and the existing bulk-delete choice.
A competing mode-pair update caused a stale YOLO+ editor to refuse its write; reload recovered
the live YOLO state. Unsaved category edits survived section navigation and could be discarded.
Light/dark and 800 px screenshots were captured and inspected. Runtime enforcement of dangerous
commands was deliberately not exercised; these cases prove configuration, persistence and UI
semantics rather than operational permission-policy certification.

Desktop tests passed 283 tests across 68 files; typecheck passed 206 source files. Targeted Biome
and the Tauri release build passed. A canonical parity test prevents the category and locked-kind
lists from drifting. Mode preflight treats the two flags as an indivisible choice, while the
existing three-way merge preserves independent category edits. The check is read-before-write,
not an atomic cross-process compare-and-swap. Full repository release checks and hosted CI were
not run, and the portable QA artifact does not update the installed application.

## Prompt refinement profile settings (2026-10-28)

Final bundled identity `fba85b5b819c-12f87dc13cdd` passed `--refinement-policy` with verified
portable checksums and no renderer errors. The settings phase ran before project/session
registration; the harness subsequently exercised a separate project-owned prompt library.

Dedicated settings expose review-on-submit, preferred language, saved model catalogs,
independent provider/model inheritance and a named refiner profile. The named profile takes
precedence according to the existing backend contract. The sample preview explicitly calls
the saved route and displays the returned actual provider/model and both language variants.
Saving preferences never invokes a model completion. Preview does not submit chat or create
a desktop conversation. Referenced profiles cannot be removed from the fallback editor.

Route preflight treats provider, model and profile as one logical choice and refuses stale
mixed routes. It checks that the selected profile chain still matches the reviewed draft and
rejects missing or emptied selected profiles. Semantically unchanged whitespace-only route
edits are omitted; an empty resulting patch reloads the latest saved values without writing.
This remains read-before-write protection, not an atomic cross-process transaction.
Catalog and preview replies use ownership generations; changing the connection or saved route
clears transient previews. Broader reconnect/concurrent-window acceptance remains open.

The focused bundled native test covers catalog selection, explicit route/profile persistence,
profile-removal protection, real local-provider routing precedence, actual-model preview,
stale route refusal and reload, independent inheritance, language/enhance persistence and
zero desktop projects/conversations during settings testing. Light/dark and 800 px captures
are retained under `.temp_files/desktop-v2-native/refinement-policy`. A first attempt reached
the correct profile model but received HTTP 400 from the fixture's single-model assertion;
the fixture now accepts an explicit model list only for this scope, retaining its strict default.
An intermediate staging attempt was refused by checksum validation because its manifest used
CRLF line endings; the manifest was rewritten with LF before native execution.

The full composer native suite passed on bundled identity `dc26a4ae5b3a-12f87dc13cdd`.
It verifies the English preference as the initial selected variant, explicit original-language
selection and approval, BTW/queue/stop-and-steer, attachments, prompt sources and approvals,
plus existing draft recovery and paired-theme cases. Later settings-only lifecycle, no-op
save and explanatory-copy changes do not alter the composer dialog; its full suite was not
repeated on the final settings artifact. The companion host was not compatible with that
suite and companion-host behavior was not verified.

Desktop tests passed 286 tests across 69 files; typecheck passed 208 source files and targeted
Biome passed 11 files. Tauri release builds passed. These tests use an isolated loopback
provider; external-model refinement quality, automatic submission/countdown policy and a
searchable per-request refiner picker remain open. Full repository release checks, coverage,
hosted CI and installed-application replacement were not performed.

## Per-request refiner selection and recovery (2026-10-28)

Final bundled identity `3f55bd6ab91b-ba12177e221c` passed the complete `--composer` native
scope with verified portable checksums and no renderer errors. It covers searched request-only
selection, no selection-time completion/profile-default/chat-model changes, real explicit
fallback completion, configured-route reset and unchanged original draft. Desktop and 800 px
picker/review captures were inspected. The same run passed the previously failing image/PDF
submission after custom-model changes, including actual image bytes, PDF extraction, >1 MB
native transport, queued media and reload; it also passed prompt resources, approvals, queue,
BTW, steer, next steps, two-window draft recovery, agent model plans, topic boundaries and
all 13 paired palettes. Companion-host compatibility was false and that host was not tested.

The review dialog now opens the native current-profile model picker for a request-only
refiner target. Search, favorites, exclusions and fresh selection preflight use the same
profile model policy as the session picker. Selection only changes the pending retry target;
it does not switch the conversation model, persist refiner defaults or invoke a completion.
Custom provider/model IDs and an explicit return to configured routing remain available.
Recovery explains timeout, unusable-output and provider failures before showing expandable
technical details. Suggested fallback and longer-window retries require explicit clicks.
The returned actual provider/model remains the provenance for the last successful rewrite.

The operation layer previously discarded every structured error field when rejecting a
correlated engine reply. A durable test failed because timeout, retryTimeoutMs and fallbackRef
were missing, then passed with EngineReplyError retaining the reply details. Recovery tests
cover nested model IDs, malformed routes, plain transport failures, unusable output and timer
overflow bounds. Timeout/empty guidance is unit-tested; actual timeout/empty native failure
injection and external-provider quality remain open.

An initial picker test could not find its alternate model: accepting a model at the loopback
provider does not register it in the saved profile catalog. The test now explicitly registers
and later removes its owned custom definition. The expanded native flow then passed refiner
selection and explicit fallback, but the later existing image/PDF case failed before provider
submission. The recorded profile still advertised vision=true. Investigation found that config
hot-reload rebuilt the active provider using wire-family defaults after the custom definition
changed, losing the active model's vision and output-limit overrides.

The credential watcher now reapplies canonical catalog/custom capabilities for the active
model before attaching the rebuilt provider. A production-watcher regression with the real
provider constructor and capability resolver failed on vision=false before the fix and passed
afterward; its family-baseline control remains false, while a properly resolved active model
retains vision=true and maxOutput=8192 across the rebuild. The watcher, provider fan-out and
model-operation suites passed 17 tests. Backend typecheck passed 314 source files. This narrow
fix does not certify simultaneous credential/model switches across independently switched tabs.

Desktop tests passed 289 tests across 70 files; desktop typecheck passed 209 source files.
Targeted Biome passed nine desktop and two backend files. Backend dependency closure, compiled
engine/asset pack and Tauri release builds passed. The first engine-build attempt could not
spawn Bun from its child PATH; rerunning with the pinned Bun directory on PATH completed.
Full repository release certification, coverage, hosted CI and installed-app replacement were
not performed. Owned QA logs/screenshots remain in `.temp_files/desktop-v2-native`.

## Selective Git staging and persistent review notes (2026-10-28)

Bundled native identity `1173e717c005-09ce8d6e111a` passed `--files` with verified portable
checksums and no renderer errors. The actual native UI staged one of two distant hunks,
verified the real index while preserving disk bytes, refused a stale review after an external
edit, and unstaged the selected indexed hunk. Light/dark and 800 px captures were inspected.
Review notes survived renderer reload and direct native SQLite readback; a peer revision
prevented a stale deletion and explicit reload showed the peer note. The scope also passed
the existing file/draft/search/edit/conflict/move/delete/diff flows and created zero desktop
conversation sessions. An intermediate stale-diff test edited the file while the post-stage
refresh was still pending, so the newer text was correctly included in the newly loaded review.
The test now waits for the acknowledged refreshed hunk list before introducing its external
edit; production assertions and stale-review protection were retained.

The native Changes workspace now opens a focused hunk review with separate index-to-worktree
and HEAD-to-index layers. New `git.hunks` and `git.hunk.apply` messages use the canonical
standalone and embedded Git routers with request correlation. The server regenerates the
Git diff, checks its reviewed SHA-256 identity and applies only the selected canonical hunk
to the index. Clients cannot submit arbitrary patch text. Working-tree bytes are not rewritten.
Project containment, literal pathspecs, isolated Git configuration, process/output limits and
strict UTF-8 decoding apply. Hunk support currently covers modified regular text files;
whole-file controls remain necessary for additions/deletions, binaries, mode changes and
conflicts. Per-line selection and merge-conflict resolution remain open.

The real-Git integration exercises two distant hunks, selected-hunk staging and reverse
unstaging, unchanged working files, stale-diff refusal, request correlation, invalid layer and
path rejection, subproject containment, invalid UTF-8 refusal and untracked-file behavior.
Three focused backend suites passed 56 tests; after strict UTF-8 handling and boundary cases
were added, the hunk integration was rerun and passed. Backend typecheck passed 315 files.
The protocol suite passed 260 tests in 15 files and typecheck passed 29 source files.

Review notes now use a dedicated allowlisted native project form in SQLite. They are separate
from conversation drafts. Saves acknowledge the database revision before replacing the shown
collection. A stale window cannot remove or replace newer notes; explicit saved-note reload
recovers it. Existing in-window notes migrate only into an absent saved collection using the
same revision guard. Notes remain bounded to 500 records and the native form payload budget.
Path/line anchors are not automatically rebased when file content changes. Thread replies,
resolution state and version-aware reanchoring remain open.

Desktop tests passed 292 tests across 71 files, including persistence/restart, peer revision
conflicts, malformed data, storage failure and existing-note migration. Desktop typecheck
passed 212 files. The full no-default-features native Rust suite passed 19 tests; its project
form test additionally covers review-note isolation, revision checks and database reopen and
was rerun after the final reopen assertion. Targeted Biome and engine/dependency/asset-pack
builds passed. Tauri release builds passed. An initial native UI run reached the new review
but failed the 800 px overflow assertion; the hunk dialog now sizes its outer container and
keeps its content within that container. Full repository coverage/release checks, hosted CI,
installed-app replacement and unrelated working-tree changes were outside this increment.

## Three-way text conflict resolution (2026-10-28)

Bundled identity `211273172880-678c0b40014d` passed the expanded `--files` native scope,
including the preceding hunk/persistent-note workflows, with verified portable checksums and
no renderer errors. The isolated fixture created a real two-branch conflict. The native editor
showed the common base and actual index stages 2/3, kept marker-containing output unsavable,
required explicit dirty-close review, refused a changed working file while retaining the local
merge draft, explicitly reloaded the new snapshot and saved/staged a reviewed merged result.
Disk content, stage-0 blob and removal of unmerged index entries were checked through real Git.
MERGE_HEAD remained, proving that resolving the file did not create a merge commit. Desktop and
800 px conflict captures were inspected. The entire scope created zero conversation sessions.

The new `git.conflict` and `git.conflict.resolve` operations share request-correlated canonical
standalone/embedded routing and the existing contained, isolated Git review process helper.
They require a regular UTF-8 modify/modify conflict with all three index stages. The reviewed
revision covers those index entries and exact working bytes. Resolution rejects stale revisions,
NUL/oversized text and standard conflict markers. A failure after writing but before staging is
reported as a partial outcome, rather than claiming the disk remained unchanged. No merge commit
is issued. The check is read-before-write; atomic file/index transactions and simultaneous external
writes remain outside this evidence. Merge editor drafts remain window-local, with an explicit
discard guard; restart-persistent unsaved merge drafts remain open.

Combined previews are limited to 1 MiB across the three sides and working file; merged output is
limited to 2 MiB. A real-index boundary case builds three valid blob stages plus a working file
exceeding the preview budget and verifies refusal without altering the index. Add/delete, rename,
binary and larger conflicts remain explicit limitations rather than fabricated empty-side views.

The conflict and hunk integration suites passed together after the shared process/path helper was
extracted. The conflict suite was rerun after adding the final combined-preview boundary case
and passed. Desktop tests passed 292 tests in 71 files; typecheck passed desktop 213, backend 316
and protocol 29 source files. The protocol suite passed 260 tests in 15 files. Targeted Biome,
backend dependency/engine builds and Tauri release build passed. An initial dependency build
encountered a temporarily missing ChronicleEvent type import in concurrent Chronicle work;
that source was already corrected on reread, without a change by this desktop increment, and
the subsequent build completed. Full repository release/coverage, hosted CI, installed-app
replacement and comprehensive conflict-type/concurrency acceptance were not performed.

## Missing-side, binary and rename conflict choices (2026-10-28)

Bundled native identity `2f8eedf96a89-e0869c855f69` passed the expanded `--files` scope with
verified portable checksums and no renderer errors. Native UI cases cover add/add with an
explicitly absent base, modify/delete with a disabled missing-side action and explicit deletion,
opaque binary side selection with no text editor, and rename/rename resolution across the
three actual unmerged paths. Choosing a side alone does not save. Binary working bytes and
the indexed blob were compared byte-for-byte. Resolving one rename path left both sibling
index entries and the unselected destination's actual bytes intact until separately reviewed.
The final file resolution left MERGE_HEAD in place; fixture-only commits between scenarios
were explicit test setup, not a resolver action. The complete scope created zero conversations.
Light/dark, 800 px binary and rename-path evidence captures were inspected.

Git review now permits an absent working file through a verified existing ancestor, including
missing parent directories, while refusing symbolic-link file/parent targets and paths outside
the project. The stage-presence map distinguishes absence from an empty file. Binary/non-UTF-8
blobs stay opaque; only a reviewed server-side blob can supply binary replacement bytes.
Explicit deletion uses the exact reviewed path. Selected side executable index mode is retained.
The snapshot revision includes the project's actual unmerged index paths as well as the selected
file/stages, so resolving a sibling makes an older rename-context review stale. Related path
metadata is bounded to 200 and the UI explicitly shows at most 50 with the recorded total;
no rename relationship is guessed from a missing side.

Independent base/ours/theirs blob reads run in parallel. Process execution, isolation and size
guards remain in place. Combined text previews retain the 1 MiB budget; blob and working-file
reads retain the 2 MiB budget. Larger files, symlink/submodule conflicts, automatic rename grouping,
cross-process atomic file/index mutation and restart-persistent unsaved merge drafts remain open.
Changes can now review deleted/conflicted paths without first fabricating a source document;
their virtual review tab is separate from cached editor text. Returning to Files loads actual
content and duplicate in-flight reads are suppressed. Binary/error diff states retain access to
the conflict resolver.

Three focused Git suites passed six tests after the shared byte/path and parallel-read changes.
The expanded variant suite then passed five tests, adding restoration through missing working
directories with explicit executable stage mode preservation. Existing stale-file, marker,
containment, UTF-8 and combined-preview-budget checks remain in the production-path integration.
Desktop tests passed 292 tests in 71 files. Desktop/backend typecheck passed 213/316 source files;
targeted Biome and compiled engine/dependency/Tauri builds passed. No dependencies changed.

An initial native wait used the general 20-second locator deadline while the acknowledged Git
operation permits 45 seconds; the dialog had closed by failure capture. Native completion waits
now allow the existing command deadline and UI processing to finish, still bounded at 60 seconds.
Another native fixture expected LF in an unselected rename target that Git had checked out as
CRLF. Its assertion now compares exact pre/post working bytes, preserving the intended no-change
contract without normalizing content or weakening the indexed-blob checks. Full repository
coverage/release checks, hosted CI and installed-application replacement were not performed.

History follow-up inspection confirmed two distinct current bounds: desktop content search caps
its window at 500, and the canonical session catalog caps a list RPC at 1000. Deeper history needs
a real continuation contract and native evidence; merely increasing a selector cannot certify it.

### Project history catalog continuation and full-catalog search (2026-10-28)

The additive `page_catalog` operation leaves the legacy list contract unchanged. Canonical SQLite
pages read an ordered identity snapshot and at most 200 full summaries inside one transaction.
Continuation revisions bind membership, ordering and the excluded project carrier; metadata-only
renames do not invalidate otherwise stable pages. Exact-ID anchors locate an older record's real
page. Membership/order drift rejects continuation until an explicit refresh. The file-store
fallback has a conservative 10,000-record budget and reports truncation rather than complete coverage.

The native library exposes 50/100/200-summary pages with range/count and previous/next controls.
Summary filters apply to the visible page. Cross-session retained-text search independently scans
the project catalog in five-record batches with query/role and catalog revision checks. A result
opens its actual page and retains the existing transcript revision guard. Rename preflight and
verified readback work on older pages. Runtimes without the additive paging contract fail explicitly.

Focused production-path checks passed: 22 core catalog/storage cases across two suites, three
authenticated catalog IPC cases, and six backend search/content-state cases across two suites.
The SQLite fixture contains 1106 records and verifies all 1105 eligible identities without
duplicates beyond the unchanged legacy 1000-record limit. The content-search fixture finds a
retained message beyond 500 newer records and rejects changed queries, missing continuation
tokens and catalog drift. Desktop tests passed 294 cases in 72 files. Contracts/core/backend/
desktop typechecks passed 126/634/316/214 source files. Targeted formatting and compiled engine/
dependency/Tauri builds passed. No dependencies changed.

Bundled native identity `ec241cf89238-e1b7d79bd098` passed
`bun apps/desktop-v2/tests/native-smoke.mjs --release --bundled --history` (exit 0).
The real project fixture seeded 1105 closed records; the visible catalog reached 1117 eligible
records before the additional membership-change fixture. All canonical pages were traversed
without duplicate identities. The native UI opened and renamed the selected record on the page
starting at offset 1000, rejected stale continuation after a new record, refreshed explicitly,
searched the full catalog and navigated the matching retained message back to its actual page.
Read/search operations and closed fixtures created no desktop conversations. Existing transcript,
project-isolation, preserved-draft reuse, native fork/resume and duplicate-writer checks also passed.
An 800 px screenshot and overflow assertion passed. Evidence is retained under
`.temp_files/desktop-v2-native/history/`, including `native-history-beyond-1000.png`,
`native-history-paging-compact.png` and `native-history-full-catalog-search.png`.

The first native run stopped before bulk seeding because its new test helper used an absent
registry root field. It now takes the project root verified by the engine; the same packaged
application then passed the complete scenario. No production fallback or acceptance assertion
was weakened. This increment did not rerun companion-host acceptance, full repository coverage/
release checks or hosted CI, and did not replace the installed application. Compressed/large
transcript acceptance, durable catalog selection/filter state and broader performance remain open.

### Structured advanced model definitions and saved reasoning propagation (2026-10-28)

Model definitions now expose grouped advanced controls instead of requiring raw JSON: effort
levels, toggle and bounded token-budget controls, interleaved replay fields, lifecycle/experimental
status and per-model SDK/API metadata. Extended numeric prices cover cache write durations,
long context, reasoning and audio. Blank overrides inherit the catalog/provider; unedited unknown
fields, reasoning policies and price tiers survive round trips. The inspector renders saved
behavior as labelled text. Explicit runtime reasoning policy takes precedence, so edits to
catalog reasoning controls require an explicit switch that removes that saved override.

The production models.dev schema accepts authored payloads. Invalid integer token bounds,
reversed ranges, duplicate control types, unsupported effort names and malformed/credentialed
endpoints fail before writing. Desktop tests passed 308 cases in 73 files and typecheck passed
216 source files. No dependency versions changed; the live test-runner registry still reports
the installed Vitest 5.0.5.

Native acceptance first exposed a false-negative saved-value check: arrays of equivalent objects
were compared with serialized key order. A durable regression failed before the fix. Structural
comparison now verifies nested values, array lengths and element order while accepting object
key reordering. The first corrected native model-management flow passed, including actual disk
readback, stale-definition refusal, unrelated price-tier preservation, definition removal and
existing key/quota/visibility/OAuth-startup cases.

An added effective-catalog assertion then exposed a separate propagation gap: configured custom
model reasoning options were saved but absent from both `provider.models` and metadata resolution.
Two real backend-path regressions failed before the fix. These paths now use the core registry's
canonical reasoning normalizer for saved controls, preserve unrelated upstream reasoning/replay
policy and respect explicit runtime policy and explicitly empty controls. Three focused backend
suites passed 71 cases; backend typecheck passed 316 source files. These checks do not establish
live external OAuth completion, provider execution of every declared reasoning control, full
repository release/coverage certification, hosted CI or replacement of the installed application.

Final bundled identity `33f5953d41f2-ab32e9424fe1` passed
`bun apps/desktop-v2/tests/native-smoke.mjs --release --bundled --models` (exit 0), with checksum
verification. The unchanged effective-catalog assertion now observes `low/high` and
`effortSupported: true` from the real `provider.models` reply after native authoring. The same run
checks rejection without storage mutation for reversed token bounds, valid structured controls,
replay/lifecycle/SDK/API/cache metadata on disk, editor reopen, stale-definition refusal,
unrelated price-tier preservation and the existing definition/key/quota/visibility/OAuth-startup
flows. Desktop tests remain 308/73 and desktop/core/backend typechecks passed 216/634/316 source
files. Targeted Biome, compiled engine/dependency builds and the Tauri release build passed.
Native screenshots and logs remain under `.temp_files/desktop-v2-native/models/`; the final
command log is `.temp_files/desktop-v2-native/model-advanced-native.log`. The installed app was
not replaced. Explicit runtime-policy and price-tier authoring, durable editor drafts and atomic
cross-window custom-model writes remain open.

The follow-up editor also authors explicit runtime reasoning policy: enabled/disabled/adaptive/
always-on defaults, disable support, documented/unsupported/undocumented effort support and
levels, and thinking retention. Unknown policy metadata survives edits. Validation rejects
contradictory always-on/disable support, missing documented levels, unknown enums and levels
declared under undocumented/unsupported effort. Explicitly returning to catalog controls removes
the runtime override while retaining the catalog options. Canonical normalization tests verify
both the authored policy and restored catalog effort vocabulary. Focused model suites passed
33 cases; the complete desktop suite passed 313 cases in 73 files with 216-file typecheck.

Bundled identity `49187302a95f-ab32e9424fe1` passed the complete native `--models` scope (exit 0).
The added policy flow authors adaptive reasoning with disable support, documented `xhigh` effort
and optional thinking retention, verifies the exact policy on disk and the `xhigh` vocabulary
from the real model catalog, reopens the editor and observes the saved values, then returns to
catalog controls. Saved policy removal and restored `low/high` catalog vocabulary are both
asserted. Existing custom-definition/schema preservation, stale-edit, key, visibility, quota and
OAuth-startup cases pass in the same run. No conversations were created by model management.
The new screenshot is `native-model-explicit-runtime-policy.png`; final command output is
`.temp_files/desktop-v2-native/model-runtime-native.log`. Targeted Biome, diff whitespace checks
and the Tauri release build passed. Price-tier authoring, durable editor drafts and atomic
cross-window writes remain open; the earlier external-service and release limitations still apply.

### Native persistent Chimera note drafts (2026-10-28)

Unsent review notes now autosave through the native project-form store, keyed by project and
SHA-256 report identity. The typed payload also verifies the original report identity on load.
The existing SQLite compare-and-swap revision check protects competing writers. Invalid/cross-
report payloads are refused. Pending edits are coalesced in order; write failures retain local
text and block posting until explicit review. Notes are limited to 100,000 characters and retain
the existing 2 MiB native form-row limit. No session is needed for draft reads or writes.

The journal form shows saving/saved/unsaved state and explicit local/saved comparisons, with
fresh revision checks before choosing either version. A version that changes again requires a
new review. Choosing a draft does not post a report note. Posting flushes pending saves and
checks the saved revision before invoking the canonical engine operation. Duplicate in-process
submissions are refused; failed submissions preserve the draft. Only acknowledged submission
clears it, and a competing newer draft is protected from that clear by the same native revision.
This does not establish an atomic transaction spanning the engine journal and desktop SQLite.

The complete desktop suite passed 319 cases in 74 files; desktop typecheck passed 217 source
files. Seven draft-controller cases cover reopen, ordered saves, submission failure/clear,
competing writers, second changes during review, clear-vs-newer-note and malformed ownership.
Three focused Rust registry cases passed, including actual SQLite reopening, report/project
isolation, unsupported keys and stale writes. Targeted Biome, Rust format and Tauri release
build passed. Existing shared-checkout changes were preserved and no dependencies changed.

Bundled native identity `3f307975d336-ab32e9424fe1` passed
`bun apps/desktop-v2/tests/native-smoke.mjs --release --bundled --chimera` (exit 0, checksums
verified). The real UI autosaves an unsent note through Tauri IPC, isolates it from another
project/report, recovers it after a renderer reload, refuses a competing native writer and
rechecks a second competing revision before permitting the reviewed local overwrite. It also
adopts the reviewed saved version without posting any report note. A final explicit post produces
one journal note, clears the native draft and remains cleared after another renderer reload.
Existing report/finding lifecycle, profile review policy, follow-up draft and no-conversation
reading checks pass in the same run. The competing writer uses the real Tauri/SQLite path;
this is not a simultaneous two-WebView stress test. Registry reopening is separately covered
by Rust tests; a complete host restart was not exercised in this increment.

Screenshots `native-chimera-note-conflict.png` and `native-chimera-note-conflict-compact.png`
capture the compared versions; the 800 px overflow assertion passes. The final command log is
`.temp_files/desktop-v2-native/chimera-draft-native.log`. The initial harness used a test socket
that does not expose form operations; it was corrected to call the application's actual Tauri
IPC, without changing the application or weakening assertions. Full repository coverage/release
checks, hosted CI, external provider acceptance and installed-application replacement were not run.

### Persistent project history view (2026-10-28)

History summary query, provider/outcome filters, empty-journal visibility, page size, selected
record and unselected-page first-row anchor now persist under the native `history-view` project
form. The renderer restores exact identities through the real catalog paging contract; saved
offsets and catalog revisions are not reused. A missing remembered identity produces a notice
and a fresh first page. A remembered provider absent from the loaded page remains a labelled
filter option. Restoring selection only reads the transcript; agent resume/fork stays explicit.

Preference updates serialize/coalesce local edits, read the latest native value and merge only
explicitly supplied fields, with at most three compare-and-swap retries. Independent fields from
other windows survive. Explicit selection clears remain writes even when that window already
has an empty local selection; a durable regression failed before correcting that case. These
are view preferences, with last successful explicit intent winning for the same field. They do
not silently resolve competing user-authored note or document drafts. Malformed storage is not
overwritten; browsing can continue with defaults and an explicit storage retry.

Eleven view-store cases and two catalog-page validation cases passed. The complete desktop suite
passed 330 cases in 75 files; desktop typecheck passed 219 source files. Three focused Rust
registry cases passed with real SQLite reopening, project isolation and stale-write refusal for
the new key. Targeted Biome, Rust formatting and the Tauri release build passed. No dependency
versions changed; the live Vitest registry still reports the installed 5.0.5. Shared-checkout work
was preserved. Native acceptance for this package is recorded below after execution.

Bundled identity `3c1cfdefb7b5-ab32e9424fe1` passed
`bun apps/desktop-v2/tests/native-smoke.mjs --release --bundled --history` (exit 0, portable
checksums verified). The fixture seeds 1105 closed records; after the additional membership
fixtures the visible catalog contains 1119 eligible records. The native UI saves all summary
filters, page size and a selected record beyond offset 1000 through actual Tauri IPC/SQLite,
adds another catalog member, reloads the renderer and restores the exact record's current page
and read-only transcript. Another project's controls remain independent. A remembered missing
record falls back to a fresh first page with a notice; an unavailable provider remains a labelled
option. A second page without any selection is also saved and recovered through its first-row
identity. Reads and preference recovery create no desktop conversations.

Existing native history transcript/search/rename, full-catalog search, stale continuation,
fork/resume, duplicate-writer and preserved-composer-draft checks pass in the same run. Screenshots
`native-history-restored-view.png` and `native-history-restored-view-compact.png` are retained
under `.temp_files/desktop-v2-native/history/`; the 800 px overflow assertion passes. Command
output is `.temp_files/desktop-v2-native/history-view-native.log`. Actual full host restart,
simultaneous two-WebView stress, companion-host acceptance for this increment, compressed/large
transcript certification, full repository release/coverage, hosted CI and installed-application
replacement were not performed.

### SAGE applicability authoring and current-source evidence (2026-10-28)

The native SAGE editor now authors and removes an applicability statement and up to four
`source_contains` checks with project-relative paths and exact literals. Form validation follows
the canonical 1,000-character statement, 500-character path and 400-character literal bounds;
checks require a statement. Invalid/absolute/traversing paths are refused before writing.
Create/update acknowledgements with applicability changes are followed by an actual record read;
missing/different stored conditions retain the editor and show a verification error. Existing
structured anchors and retention/audience/lifecycle controls remain separate.

An explicit Source evidence card requests the additive `reviewValidity` option on
`memory.sage.get`, with the selected revision. Both host routers supply their own project root.
The handler uses SAGE's canonical normalization and injection-validity checker, including its
250 ms budget, project containment and at most four 64 KiB source reads. Only stored check text,
status, observed revision, time and source hashes return; source file bodies do not. Ordinary
record reads do not inspect files. Missing, oversized, outside-project or unavailable sources
remain unknown; literal absence is distinct from unknown. Overall applicability remains unknown
and human-reviewed even when a literal is found. Review never mutates memory lifecycle/counters.
Old hosts without review metadata refuse the UI check; stale record revisions fail explicitly.
Evidence is transient and clears on record/revision/runtime changes or UI reload. This is a
current-source review, separate from a live injection/context trace and vector retrieval.

The complete desktop suite passed 343 cases in 76 files; desktop typecheck passed 221 source
files. Three focused backend suites passed 70 cases and backend typecheck passed 316 files.
Three canonical SAGE validity/injection suites passed 14 cases; SAGE typecheck passed 162 files.
Real SQLite/filesystem route checks cover CRLF-normalized matching, literal absence, missing and
oversized sources, unchanged stored records, no source-body disclosure, outside-project junction
containment, ignored client-supplied roots, stale/missing revisions and statement-only conditions.
Targeted Biome, compiled dependency/engine builds and Tauri release build passed. No dependencies
changed; the live Vitest registry still reported the installed 5.0.5.

Bundled identity `5c75e2ab9510-c2030f74b927` passed
`bun apps/desktop-v2/tests/native-smoke.mjs --release --bundled --sage` (exit 0, portable checksums
verified). The UI creates four source checks, refuses invalid paths without creating a record,
observes found/missing/unknown results, detects a real source edit, refuses stale memory revision
and another project's record, cancels edits without a write, explicitly clears and re-adds
conditions, verifies updated readback and reopens after renderer reload without replaying old
source evidence. The same flow works while Vector Memory is disabled and creates no desktop
conversations. The 800 px overflow assertion passes. Screenshots and result are retained under
`.temp_files/desktop-v2-native/sage-validity/`; command output is
`.temp_files/desktop-v2-native/sage-validity-native.log`.

This focused scope does not replace the full native suite, live SAGE injector trace acceptance,
every lifecycle/repair/concurrent-write case, full repository release/coverage gates, hosted CI
or installed-application replacement. No external provider calls were needed.

### Conversation usage and cost workspace (2026-10-28)

Tools now opens a dedicated session-owned Usage & cost workspace while the resting chat keeps
its compact footer. The workspace separates accumulated disjoint input/output/cache token
traffic, the last provider-reported request and the current context snapshot. The latter may
change after compaction without a new provider response. Cumulative and last-request cache
ratios, routed-provider counters, optional TTL splits, qualified gross cache-read discount and
live/manual refresh have explicit labels. Read failures retain the last successful snapshot;
responses for another session are refused. Unsubmitted chat drafts survive navigation.

The additive `stats.get.pricing` detail preserves the legacy `cost` field for existing clients.
It reports known/partial/unavailable aggregate rates, explicit input-rate cache fallback, saved
model price overrides, per-category estimates and the known-priced subtotal. Missing rates are
not converted into a free-price claim. Explicit zero rates remain valid. The resting-chat chip
uses the new availability distinction and hides ambiguous legacy zero prices. This is current
model aggregate-rate estimation; historical model routing, tiers, TTL-specific cache-write
pricing, auxiliary-worker aggregation and invoices are not reconstructed by this scope.

The complete desktop suite passed 349 cases in 77 files; desktop typecheck passed 223 source
files. Three focused backend pricing/introspection suites passed 33 cases, with 317-file backend
typecheck. Real counter tests account cold/warm responses and separately change the context
snapshot, proving that the last provider request remains distinct. Other tests cover unknown,
partial and explicit-zero prices, saved overrides, arithmetic/category validation, session
ownership and the resting-chat chip. Targeted Biome and compiled dependency/engine/Tauri builds
passed. No dependencies changed; the live Vitest registry reported installed version 5.0.5.

Bundled identity `3edad3321000-fbb0c8a21f7a` passed
`bun apps/desktop-v2/tests/native-smoke.mjs --release --bundled --usage` (exit 0, portable checksums
verified). Two real loopback provider responses produce 725 accumulated tokens, 80% cache hit
for the latest provider request and approximately 68.6% cumulatively. The configured current-rate
estimate is verified against the engine response. The UI exercises live/manual refresh,
preserved composer text, an isolated second session with zero usage and an unpriced model,
and return to the original session's counters. The 800 px overflow assertion passes.
Screenshots/results remain under `.temp_files/desktop-v2-native/session-usage/`; command output
is `.temp_files/desktop-v2-native/session-usage-native.log`.

This focused local scope does not complete project/profile usage aggregation, historical cost
attribution, broader reconnect/restart stress, companion-host certification, full release/coverage
gates, hosted CI, external-provider billing acceptance or installed-application replacement.
## Council seat-default rotation (2026-10-28)

- Added a separate ordered `brain.council.seats` editor to native Brain policy settings. Catalog
  and custom decision lenses, inherited/enabled/disabled veto, reorder/remove, and built-in reset
  remain independent of explicit voter model references, weights and judge selection.
- Labels follow actual engine precedence: explicit voter preferences override rotation values;
  missing preferences use the rotation. Pool-derived voters are limited by rotation length.
  An empty configured rotation restores executor, skeptic (veto enabled), auditor.
- Read-before-write conflict refusal treats the rotation as an ordered atomic value. Saved
  readback is verified; explicit `false` survives disk/reload, omitted veto remains inherited,
  and reset removes the configured override. Empty lens rows are rejected before a write.
- Desktop suite: **350 tests / 77 files PASS**. Desktop typecheck: **223 files PASS**.
  Focused Biome checks: **6 files PASS**. Tauri release build: **PASS**.
- Bundled native acceptance: `bun apps/desktop-v2/tests/native-smoke.mjs --release --bundled
  --brain-policy`, **exit 0 / PASS**, portable identity `1204ca39a10d-fbb0c8a21f7a`, checksums
  verified. Exercised add/reorder/remove, three veto states, combined policy/target save,
  actual profile disk/readback, reload, independent stale-seat refusal with draft preservation,
  built-in reset and empty-row rejection. Existing model-pool, monitor and trace acceptance
  also passed. No model completion requests were made by settings acceptance.
- Inspected the 800px native seat-default screenshot; no horizontal document overflow.
  Artifacts: `.temp_files/desktop-v2-native/brain-policy/native-brain-seat-defaults.png`,
  `native-brain-seat-defaults-compact.png`, and `native-result.json` in the same directory.
  Logs: `.temp_files/desktop-v2-native/brain-seats-native.log` and `.err`.
- This verifies configuration behavior in the native application. Real council deliberation,
  external-provider quality/billing, hosted CI, full repository certification and installed
  application replacement were not performed in this increment.
## Desktop implementation commit series (2026-10-28)

The pending desktop implementation was separated from unrelated shared-checkout work into:

| Commit | Scope |
| --- | --- |
| `c7eeb5211` | Revision-aware retained conversation catalog paging |
| `25c9f1a21` | Engine APIs, request correlation, structured policies, history/recovery, Git review and source evidence support |
| `e22d3362c` | Native registry/drafts, recorded conversation restoration and host contracts |
| `aa195a088` | Structured provider, model, Brain, fleet and execution/refinement/review settings |
| `4f3b5d4c3` | Project knowledge, engineering tools, history and persistent secondary drafts |
| `b089b1334` | Session tools, chat/composer integration and native acceptance coverage |
| `e9906c6a6` | Shared error scrubbing for Git hunk and conflict handler failures |

Verification on the shared working snapshot:

- Desktop: **350 tests / 77 files PASS**; **223 source files typecheck PASS**.
- Backend final full package run: **3335 tests / 340 files PASS**, exit 0, using
  `WRONGSTACK_VITEST_MAX_WORKERS=4 bun run test` from `packages/webui-server`.
  Log: `.temp_files/desktop-v2-server-precommit-certified.log`.
- Backend source typecheck: **317 files PASS**.
- Core focused history/catalog/Brain round-trip checks: **8 tests / 3 files PASS**.
- Native Rust tests: **19 PASS**; binary/doc-test targets contain zero additional tests.
- Before the final green backend run, protocol totals were updated for four new client Git
  messages and two snapshot replies. The older-than-500 search fixture now seeds real writer-format
  transcript files rather than performing hundreds of unrelated create/close durability cycles;
  its search/revision assertions are unchanged. Git review handlers now use the shared credential
  scrubbing error helper, satisfying the existing architecture regression guard.
- Every commit ran corruption, logging and relative-import guards. The repository's existing
  total-dirty-file guard ceiling was explicitly raised to 800 for this known 773-file shared
  snapshot; staged files remained limited to each reviewed group. Newly introduced relative
  dependencies were included with their first consumer.
- The user authorized skipping **only generated Core API snapshots and architecture report
  production for this commit series**, because shared unstaged/untracked inputs would mix unrelated
  work into generated artifacts. The temporary per-command hook retained all other hook steps;
  the repository's configured `.githooks` path and original hook were not changed.
- Committed paths were checked against the reviewed desktop plan. Unrelated bench, prompt,
  security/fix work and agent learning files remain outside these commits. Mixed preference files
  include only companion-policy hunks; their unrelated prompt-toggle edits remain uncommitted.
- Prior native acceptance evidence in this document remains tied to its recorded portable hashes.
  This commit checkpoint does not certify a fresh clean checkout, full repository release gate,
  hosted CI or installed application replacement.
## Monitor override inheritance reset (2026-10-28)

- Native Brain policy now distinguishes saved monitor overrides from inherited engine defaults.
  The reset button previews defaults without writing. The operator can keep saved overrides or
  explicitly save the reset. Preview fields are disabled to avoid mixing overrides with a reset.
- Reset uses the existing `monitor: null` engine contract, removing the entire override group,
  including custom file-edit matching and additional signal settings. It does not pin today's
  defaults as explicit values. A changed monitor group is rejected before writing; an already
  cleared live monitor is accepted. Independent Brain and trace edits remain separate.
- Saved readback verifies that no monitor overrides remain. Discard/reload clear pending reset
  intent. Native acceptance verifies preview/undo, no early write, stale-reset refusal, combined
  trace-capacity edit, actual config-file removal, other council/risk preservation and inherited
  values after renderer reload. No model completion requests were made.
- Desktop: **351 tests / 77 files PASS**, **223 source files typecheck PASS**. Focused Biome:
  **4 files PASS**, without warnings. Fresh engine build and Tauri release build: **PASS**.
- Bundled native `--brain-policy`: **exit 0 / PASS**; portable identity
  `85b23f01e9bc-a06bfc7bb563`, engine bundled and checksums verified. Existing seat, monitor,
  trace, theme and compact-layout acceptance also passed. Inspected
  `.temp_files/desktop-v2-native/brain-policy/native-brain-monitor-inherited.png`.
  Logs: `.temp_files/desktop-v2-native/brain-monitor-reset-native.log` and `.err`;
  acceptance result: `.temp_files/desktop-v2-native/brain-policy/native-result.json`.
- The native application still requires separate real council execution/quality acceptance,
  cross-runtime policy refresh and broader release certification. No installed binary was replaced.
## Structured model context price tiers (2026-10-28)

- Native model settings now author the observed catalog shape
  `cost.tiers[].tier = { type: "context", size: <tokens> }`. Rows expose context thresholds and
  input/output/cache/reasoning/audio rates in USD per million tokens; add, reorder, remove and
  explicit whole-schedule removal remain drafts until Save. Read-only detail shows human-readable
  saved thresholds/rates. Blank rates remain unspecified; explicit zero is preserved.
- Rejects non-positive/fractional/unsafe thresholds, duplicate context thresholds, negative/non-finite
  rates and new rows without any price. Unknown row/nested metadata survives supported edits;
  provider-specific rows and unsupported root formats remain preserved until explicit removal.
- Existing structured `context_over_200k` schedules are displayed separately, retained during unrelated
  edits and protected from the scalar input. The shared schema now accepts both legacy scalar rates
  and observed nested schedules while retaining future keys and validating known numeric fields.
- Saved tier edits/removal require exact tier-array readback rather than only a subset match.
  Existing whole-definition stale-edit preflight remains. This is catalog metadata authoring;
  historical billing and tier-aware Usage & cost calculations remain separate work.
- Registry format verified directly against [the upstream catalog](https://models.dev/api.json)
  on this date; sampled context tiers use `tier.type=context` and `tier.size`, including nested
  `context_over_200k` schedules. No package dependency or framework version changed.
- Before-proof uses preserved HEAD copies without overwriting production source:
  `.temp_files/desktop-v2-price-tiers/proof.mjs --before`, **exit 1 / assertion RED**;
  scalar control PASS, nested schedule accepted=false and preserved=false. The identical production
  assertions after the patch report accepted=true and preserved=true, **exit 0 / PASS**.
  Evidence: `red.log` and `green.log` in that directory. Durable regressions are in the core schema
  suite and desktop `model-price-tiers.test.ts`.
- Desktop: **365 tests / 78 files PASS**, **225 files typecheck PASS**. Core schema: **12 tests /
  1 file PASS**; core source typecheck: **634 files PASS**. Focused Biome: **10 files PASS**.
  Fresh engine build and Tauri release build: **PASS**.
- Real bundled native `--models`: **exit 0 / PASS**, portable identity
  `7ef0ce69f3ea-890d72a48a36`, bundled-engine/checksum verification PASS. Exercised canonical saved
  schedule loading, unrelated edit preservation, row add/reorder/remove, explicit zero/blank,
  duplicate refusal before storage, actual profile disk/readback, reopen and whole-tier removal
  retaining base/legacy prices. Existing provider visibility/OAuth-metadata/catalog/key/quota
  acceptance also passed; no external OAuth authentication or provider billing was certified.
- Inspected `.temp_files/desktop-v2-native/models/native-model-price-tiers-compact.png` at 800px;
  no document or tier-panel horizontal overflow. Desktop screenshots and `native-result.json` are
  in that directory. Logs: `.temp_files/desktop-v2-native/model-price-tiers-native.log` and `.err`.
- Full repository release/coverage, hosted CI, installed app replacement, live provider invoices,
  and durable model-editor draft recovery were not performed in this increment. Shared-checkout
  HEAD advanced independently during verification; these results describe the tested dirty source
  snapshot and exact recorded native build, not a pristine checkout certification.
## Durable native model-editor drafts (2026-10-28)

- Added a native SQLite `profile_form_drafts` table, separate from project forms and conversation
  drafts. Trusted Tauri IPC exposes only `profile-draft.get/save`; model-editor keys are restricted
  to a provider-derived SHA-256 namespace. Draft payloads are object/null values, bounded at 2 MiB.
  Saves and clears use `BEGIN IMMEDIATE`, exact expected revision checks and checked acknowledgements.
- The desktop profile context keeps one parked editor per provider. A versioned envelope retains
  provider ownership, model identity, original saved definition/baseline, typed form values, reasoning
  and price-tier edits, including invalid-in-progress numbers. Unsupported/cross-provider formats
  fail closed. Autosave never writes provider configuration or creates a project/session.
- Reopen displays an explicit Continue/Discard notice rather than applying or automatically opening
  the draft. Provider refresh retains the current editor's provider identity. Local and saved forms
  have readable comparisons, including capabilities, reasoning, lifecycle, connection metadata and
  price tiers. Saved choices are read again before replacement; intervening changes require a new
  review. Conflicted local edits remain in the current window until a reviewed choice.
- Applying a model first flushes and verifies the native draft revision and checks that the rendered
  editor matches the acknowledged draft. Existing saved-model stale-edit checks remain. Provider
  save/readback is followed by revision-checked draft cleanup. A newer peer draft cannot be erased by
  old cleanup, and a failed clear retains the editor. This is not an atomic transaction spanning
  provider config and native draft storage.
- Desktop full suite: **371 tests / 79 files PASS**. Typecheck: **228 source files PASS**.
  New controller tests cover complete restoration, ownership/format rejection, ordered in-flight
  autosave, explicit conflict resolution, changed-again review, stale application/cleanup, bad
  acknowledgements and mismatched rendered-form preflight. Focused Biome: **8 files PASS**;
  Rust formatting check PASS. Native Rust: **20 tests PASS**, including SQLite reopen, independent
  provider keys, no-project operation, stale saves/clears, payload/key limits and invalid inputs.
- Tauri release build PASS. Final real bundled `--models` acceptance: **exit 0 / PASS**, portable
  identity `59b87f3dc9da-890d72a48a36`, bundled engine/checksum verification PASS. Tested unfinished
  negative-price recovery across renderer reload, explicit resume/discard, native-IPC-injected peer
  writes, changed-again refusal, saved-version choice, actual model application/readback, acknowledged
  cleanup and provider isolation. Resolution assertions wait for native storage acknowledgement.
  Existing price-tier/catalog/provider visibility/OAuth-metadata/key/quota scopes also passed.
- Inspected `native-model-draft-comparison-compact.png` at 800px, with no document horizontal overflow.
  Artifacts: `.temp_files/desktop-v2-native/models/`; final `native-result.json` is tied to the portable
  identity above. Logs: `.temp_files/desktop-v2-native/model-drafts-native.log` / `.err`,
  `model-drafts-build.log` / `.err` and `model-draft-rust.log`.
- Storage is scoped to the current native desktop data/profile context; active WrongStack profile
  switching, orphaned-provider draft administration and future format migration remain open.
  A full application-process restart/abrupt-termination and actual concurrent multi-window stress
  were not exercised; renderer reload plus SQLite close/reopen were verified separately. Full
  repository release/coverage, hosted CI and installed application replacement were not run.
## Actual process restart acceptance for model drafts (2026-10-29)

- Added a dedicated `--model-draft-restart` native acceptance scope. It launches the real portable
  Tauri application with a fresh WebView2 data directory on every launch, terminates the actual UI
  process twice, and separately terminates/restarts the owned host and engine tree twice. Numeric
  process identities and observed exit/signal state are recorded; cold restart also checks that the
  host authentication identity changes without logging its token.
- The test confirms an exact acknowledged native SQLite draft snapshot across UI-only and complete
  host/engine restarts, including an unfinished negative price and the original model definition
  baseline. Recovery remains opt-in and never adds the unfinished model to provider configuration.
- A model definition changed independently before a cold restart cannot be overwritten by the
  recovered stale draft. Local form values remain visible on refusal. Explicitly discarded drafts
  stay cleared after a subsequent process restart. Project/session registry membership is preserved.
- Cleanup and restart operate only on this test's unique `mkdtemp` directory and authenticated owned
  host PID. Resolved temporary-directory boundaries are checked before process cleanup and recursive
  removal. The same bounded scoped cleanup helper is shared with the normal harness teardown.
- The initial harness attempt incorrectly treated Windows `exitCode=null` with `signalCode=SIGTERM`
  as a live UI. The corrected assertion records a real process exit through its code or signal.
  Fixture teardown preserves the original failure when a page has already closed.
- Final native command: `bun apps/desktop-v2/tests/native-smoke.mjs --release --bundled
  --model-draft-restart`, **exit 0 / PASS**, portable identity `59b87f3dc9da-890d72a48a36`.
  Bundled engine/checksum verification PASS. Four restarts produced five distinct Tauri PIDs;
  both cold restarts changed native host PIDs and both UI-only restarts retained the host.
- Desktop package checks remain green: **371 tests / 79 files PASS**; **228 source files typecheck
  PASS**. Focused Biome: **2 files PASS**. This acceptance increment reuses the recorded portable
  executables; runtime source did not require a change or a rebuild.
- Artifacts: `.temp_files/desktop-v2-native/model-draft-restart/native-result.json`,
  `native-model-draft-restarts.json`, `native-model-draft-cold-recovered.png` and
  `native-model-draft-cold-stale-refusal.png`. Logs: `.temp_files/desktop-v2-native/model-draft-restart.log`
  and `.err`. The final stale-refusal screenshot was inspected.
- This closes the previously unexercised complete application-process restart case for acknowledged
  model-editor drafts. It does not guarantee the last unacknowledged keystroke survives termination,
  or certify power loss, long-running repeated crashes, actual concurrent multi-window UI stress,
  active profile switching, the full release/coverage matrix, hosted CI or installed-app replacement.
## Profile-ownership verification and saved-draft administration (2026-10-29)

- Verification of the committed profile-ownership increment (`a7827d8a8`, `4fcafaf8d`) on a clean
  tree. Desktop suite before this increment: **373 tests / 80 files PASS**; typecheck **231 PASS**.
  Full `packages/webui-server` run with `WRONGSTACK_VITEST_MAX_WORKERS=2` and no concurrent native UI
  or build: **3337 tests / 341 files PASS** in 299 s, including
  `project-history-search.test.ts`. No test, fixture, timeout or worker count was changed. The
  earlier single timeout occurred during a concurrently loaded run; its cause is not further
  diagnosed, and a later loaded run could still reproduce it.
- Runtime metadata audit: `profileIdentity` is supplied by the standalone `startWebUI` host used by
  the desktop engine. The CLI-embedded WebUI router does not supply it, so desktop model settings
  fail closed there with reconnect guidance rather than inventing an identity.
- New native `profile-draft.list` IPC (trusted shell allow-list) returns typed ownership summaries
  of parked model-editor drafts: key, revision, timestamp, size, envelope support and text-typed
  provider/profile/profile-name/model fields. Bodies are not returned. Cleared rows are omitted;
  the listing is bounded at 200 rows with an explicit truncation flag.
- Model catalog gains a **Saved drafts** dialog. Ownership is trusted only when the stored owner
  hashes back to the row's own storage key. Drafts are grouped as connection removed, earlier
  unassigned, another profile, unrecognized (missing/malformed/forged owner) and this profile.
  Reachable drafts open their provider; the editor keeps managing them. Unreachable drafts can be
  discarded with a confirmation, using the listed revision, so a draft rewritten after listing is
  never erased. Provider configuration is never written. New saves also record the profile display
  name beside the unchanged opaque owner ID.
- Checks: desktop **377 tests / 81 files PASS**; typecheck **233 PASS**; focused Biome **8 files
  PASS**; Rust fmt PASS; native Rust **21 tests PASS** (new listing test covers typed extraction,
  mistyped envelopes, cleared-row omission, body exclusion and the 201-row truncation boundary).
- Native acceptance on portable identity `2f5045c5270f-8d5e009090b5`, bundled engine/checksums
  verified, all **exit 0 / PASS**: `--model-profiles` (now also seeds a removed-connection draft,
  a second-profile draft and a forged-owner draft; verifies grouping, stale-listing discard refusal
  preserving the newer peer draft, acknowledged discards and unchanged provider config), `--models`
  and `--model-draft-restart` (four restarts, two cold host changes). This closes the previously
  unrun `--models` and restart scopes against the profile-aware bundle.
- Inspected `model-profiles/native-model-draft-administration.png`. Logs:
  `.temp_files/desktop-v2-native/draft-admin-*.log` / `.err`, `s2-backend-full.log`,
  `s2-desktop-test.log`.
- Not covered: profile rename/move migration, future draft-format migration, existence checks for
  other profiles, actual concurrent multi-window UI stress, full repository release/coverage,
  hosted CI and installed-app replacement.
## Version-bound file saves (2026-10-29)

- Engine contract: `files.read` now reports `sha256` of the raw bytes read (byte-order marks and
  CRLF included). `files.write` accepts optional `expectedSha256`; inside a per-resolved-path
  in-process queue the engine re-hashes the current bytes immediately before its atomic temp+rename
  and writes only on a match. A mismatch replies `success: false`, `conflict: true`,
  `currentSha256` (null when the file was removed) and a `FILE_CONFLICT` error; nothing is written
  or recreated. Unconditional writes keep working and are queued with conditional ones. Payload
  types are now validated (`filePath`/`content` strings, lowercase 64-hex hash).
- Boundary: this serializes and verifies every save that goes through the engine (all windows and
  surfaces sharing it). It is not an OS lock; an external process writing in the instant between the
  engine check and the rename can still be replaced. Agent write tools do not take this queue.
- Desktop `saveFileVersion` binds a normal save to the disk version whose text equals the editor
  baseline, and an explicit overwrite to the exact version shown in the conflict review. A newer
  disk edit during review opens a fresh review instead of being replaced; a removed file cannot be
  silently recreated from the review. Engines that do not report a hash fail closed with the draft
  retained.
- Checks: backend proof `tests/file-write-conditional.test.ts` (raw-byte hash with BOM/CRLF,
  matched write, stale refusal without writing, removed-file conflict, three concurrent saves bound
  to one version with exactly one winner, malformed payloads). Mutation check: removing the queue
  turns the race case RED (3 winners); restored GREEN. Full `packages/webui-server` with 2 workers:
  **3343 tests / 342 files PASS**; typecheck **318 PASS**. Desktop **382 tests / 82 files PASS**
  (new `file-save.test.ts`: baseline save, pre-write conflict, check-to-write race, reviewed-version
  overwrite, legacy engine refusal); typecheck **234 PASS**; focused Biome **7 files PASS**.
- Native `--files` on portable identity `93623092f94f-f3cd0165f635`, bundled engine/checksums
  verified: **exit 0 / PASS**, including the new scenario: a second external edit while the
  conflict review is open is not overwritten and is reviewed again; the reviewed overwrite then
  reaches disk; a direct engine write with a stale hash is refused with the current disk hash and
  leaves the file intact; a matched engine write succeeds and the stale editor baseline is
  reconciled through the conflict review. All existing file, hunk, merge and conflict-variant
  scenarios passed. Inspected `files/native-file-version-conflict.png`. Logs:
  `.temp_files/desktop-v2-native/file-save-*.log` / `.err`.
- Not covered: OS-level exclusion against external writers, large-tree/large-file acceptance,
  symlink-target saves beyond the existing containment tests, actual concurrent multi-window UI
  stress, full repository release/coverage, hosted CI and installed-app replacement.
## Durable Project Kit parameter drafts (2026-10-29)

- New generic `DurableFormDraft<T>` (`src/durable-form-draft.ts`): autosave through native
  revision-checked project form storage, stop-and-review on `DRAFT_CONFLICT`, explicit
  keep-local/use-saved resolution with changed-again refusal, and cleanup that only removes the
  exact submitted value and refuses to erase a newer peer draft.
- Project Kit parameters use it under native key `kit-parameters:<sha256(kit name)>` (new Rust
  allow-list entry, project-scoped). The envelope records the kit name and a canonical SHA-256 of
  the input schema; NaN/Infinity positions travel beside the JSON value so an unfinished number
  restores as unfinished rather than `null`. Prototype-path steps are refused.
- Same-contract drafts restore automatically with a visible "Restored unsent parameters" status
  and a reset; drafts typed against an older contract are shown but not applied until the person
  uses or discards them. The draft is cleared only after the request reaches the conversation
  draft. `KitValue` now shows non-finite numbers as "Not entered".
- Checks: desktop **403 tests / 83 files PASS** (the shared tree also holds unrelated concurrent
  mailbox work); new `kit-parameter-draft.test.ts` covers special-number round trip, foreign
  kit/format/prototype refusal, key-order-independent fingerprint, peer review, submitted-only
  cleanup and stale-cleanup refusal. Typecheck **239 PASS**; Biome on changed files PASS (one
  pre-existing CSS specificity warning); Rust fmt PASS; native Rust **21 tests PASS** (form-draft
  test extended with the kit key and malformed-key refusal).
- Native `--kit` on portable identity `991bea41d8fd-f3cd0165f635`, bundled engine/checksums
  verified: **exit 0 / PASS**. New `native-kit-parameters.mjs` verifies cleanup after the existing
  conversation handoff, restore after a real renderer reload including an empty number field, a
  peer write through native IPC stopping this window's autosave for review without overwriting it,
  adopting the saved values, and a changed `kit.json` contract showing saved values without
  applying them, then discarding them. Existing kit scenarios still pass. Inspected
  `kit/native-kit-parameter-conflict.png` from the first run (before the "Not entered" label fix;
  the final run asserts the label). A formatter-only change to `KitParameterForm.tsx` followed
  the final native run. Logs: `.temp_files/desktop-v2-native/kit-draft-*.log` / `.err`.
- Not covered: full application-process restart for kit drafts (renderer reload plus native
  storage only), actual concurrent multi-window UI stress, the remaining secondary forms, full
  repository release/coverage, hosted CI and installed-app replacement.

## Durable skill edit drafts (2026-10-29)

- SKILL.md edits now autosave through `DurableFormDraft`. Project skills use native project form
  storage under `skill-editor:<sha256(['skill-editor', null, source, name])>`; profile skills use
  native profile draft storage keyed with the verified runtime profile ID. When the profile engine
  reports no identity, editing still works but the screen states that edits are not kept. Both Rust
  key allow-lists accept only the hashed `skill-editor:` form.
- The envelope records skill name, source, profile owner, the disk text the edits started from
  (`base`) and the edited body (512 KiB bounds). Edits matching the current disk text restore into
  the editor after a reload with a visible status; edits made against an older disk text are shown
  beside the current file and are applied only through "Continue with my edits" (which rebases
  them onto the reviewed file) or removed through "Discard my edits". Reverting to the disk text
  clears the draft. Parked edits are cleared after a verified save, before the new disk text is
  shown, and on explicit discard from the leave guard.
- Checks: desktop **416 tests / 85 files PASS** (shared tree includes unrelated concurrent work);
  new `skill-editor-draft.test.ts` covers profile/source/name key separation, foreign-owner and
  oversize refusal and a native-slot round trip. Typecheck **242 PASS**; Biome on changed files
  PASS; Rust fmt PASS (after a formatter-only test-line change); native Rust **21 tests PASS** with
  project and profile `skill-editor:` acceptance and malformed-key refusal.
- New native `--skills` scope runs the existing skill scenarios plus `native-skill-drafts.mjs` on
  portable identity `c445308cf0bc-f3cd0165f635`, bundled engine/checksums verified: **exit 0 /
  PASS**. Verified acknowledged native storage of edits, restore after a real renderer reload, an
  external SKILL.md change showing the earlier edits for review without loading them into the
  editor, explicit continue rebasing the stored base, a verified save writing the reviewed text
  and draft cleanup. Existing create/edit/invalid-document/leave-guard/profile-creation scenarios
  still pass. Inspected `skills/native-skill-draft-review.png`; both texts start at the top, so a
  late difference needs scrolling.
- Not covered: profile-skill draft native acceptance (unit and Rust only), full application
  restart, actual multi-window stress, a version-bound engine `skills.edit`, full repository
  release/coverage, hosted CI and installed-app replacement.

## Durable Design Studio edits (2026-10-29)

- Unsaved color overrides, their saved-override baseline and tuning fields autosave through
  `DurableFormDraft` under the project form key `design-edits` (new Rust allow-list literal). The
  envelope records the active kit; entries are bounded and prototype keys are refused.
- Persistence follows the studio state itself, so a verified `design.set`/`design.tune` (which
  empties the edits) or an explicit discard also clears the native draft. Edits for the active kit
  restore after a reload with a visible status; edits recorded for a kit that is no longer active
  are reported and can be discarded, never applied. A peer-window write stops this window for an
  explicit keep/use-saved choice.
- Checks: desktop **419 tests / 86 files PASS** (shared tree includes unrelated concurrent work);
  new `design-edit-draft.test.ts` covers round trip, hostile/unsupported envelopes and blank-tuning
  emptiness. Typecheck **244 PASS**; Biome PASS; Rust fmt PASS; native Rust **21 tests PASS** with
  `design-edits` acceptance, project isolation and near-miss key refusal.
- Native `--design` on portable identity `27e326bab38f-344ee89c60b0`, bundled engine/checksums
  verified: **exit 0 / PASS**. `native-design-drafts.mjs` verified acknowledged storage, reload
  restore of an edited color, discard clearing native storage, and a seeded other-kit draft being
  reported without being applied, then discarded. Existing design scenarios still pass. The
  bundled engine was built from the shared working tree, which contained another agent's
  uncommitted `packages/core` and `packages/cli` edits; this run does not certify those.
- Not covered: full application restart, actual multi-window stress, atomic engine-side override
  writes, full repository release/coverage, hosted CI and installed-app replacement.

## Durable requirement resource inputs (2026-10-29)

- New `usePersistedFields` keeps small typed-but-not-submitted inputs in native project storage
  through `DurableFormDraft`. Values equal to the defaults store nothing, so a successful add/save
  that resets the inputs also clears the native copy. The codec accepts only the listed fields of
  one owner as bounded strings; a peer-window write requires an explicit keep/use-saved choice.
- Both requirement resource forms use it: the new-request editor under
  `requirement-resource-input:new` and the per-record append form under
  `requirement-resource-input:<reqi_ id>` (new Rust allow-list, same id validation as record
  drafts). `projectFormDraftStorage` was added to `platform.ts` and threaded through `ProjectSdd`.
- Checks: desktop **421 tests / 87 files PASS** (shared tree includes unrelated concurrent work);
  new `persisted-fields.test.ts` covers owner/field/size refusal. Typecheck **245 PASS**; Biome
  PASS; Rust fmt PASS; native Rust **21 tests PASS** with `new`/`reqi_` acceptance, project
  isolation and malformed-owner refusal.
- Native `--sdd` on portable identity `d59e54ae4177-344ee89c60b0`, bundled engine/checksums
  verified: **exit 0 / PASS**. `native-requirement-resource-input.mjs` typed a resource name and
  reference on a recorded intake, confirmed the acknowledged native copy, performed an actual UI
  process restart, found both values restored with a visible status, then the existing flow saved
  the resource and the native copy was cleared. All other requirement/SDD scenarios still pass.
  After that run the conflict group was changed from a `div role="group"` to a `fieldset` (Biome
  accessibility warning); this markup is not exercised natively. The bundled engine was built from
  the shared working tree with another agent's uncommitted core/cli edits.
- Not covered: native proof of the new-request resource inputs (unit/Rust only), multi-window UI
  stress, full repository release/coverage, hosted CI and installed-app replacement.

## Durable roster role documents (2026-10-29)

- `RosterDocument` keeps its in-window cache and now also stores unsaved text through
  `DurableFormDraft` under `roster-document:<sha256(['roster-document', role, kind, skill])>` in
  native project storage (new Rust allow-list prefix). The envelope records role, kind, skill, the
  stored text the edit started from and the edited text (1 MiB bounds). Codec/key logic lives in
  `roster-document-draft.ts`; the platform-bound controller lives in `roster-document-store.ts` so
  the codec stays unit-testable.
- On open without an in-window copy, parked text is restored with its original baseline; if the
  stored document differs from that baseline, the existing stored-text comparison opens
  immediately. Save success, "Use stored text" and "Discard document draft" clear both copies;
  "Keep draft and close" keeps them. A peer-window write requires keep/use-saved review.
- First native attempt failed on a test expectation only: role loaders trim document boundaries,
  so the stored text shown lacks the trailing newline written to disk. The product behavior
  (restore and immediate comparison) had already passed; the assertion now compares trimmed text,
  consistent with the component's documented trim contract. The first unit run also failed to load
  because the codec module imported the platform layer; it was split as above.
- Checks: desktop **423 tests / 88 files PASS** (shared tree includes unrelated concurrent work);
  new `roster-document-draft.test.ts` covers key separation, owner refusal and size bound.
  Typecheck **247 PASS**; Biome PASS; Rust fmt PASS; native Rust **21 tests PASS**.
- Native `--roster` on portable identity `4700df703def-344ee89c60b0`, bundled engine/checksums
  verified: **exit 0 / PASS**, including reload restore of an identity draft and the immediate
  comparison after an external `identity.md` change, then reviewed cleanup. All existing roster
  scenarios still pass. The engine was built from the shared tree with another agent's uncommitted
  core/cli edits.
- Not covered: runtime-override and role-input durability, full application restart for role
  documents, multi-window UI stress, full repository release/coverage, hosted CI and installed-app
  replacement.

## Durable roster runtime overrides and a stale-snapshot fix (2026-10-29)

- `RosterRuntimeEditor` stores its unsaved override and baseline through `DurableFormDraft` under
  `roster-runtime:<sha256(['roster-runtime', role])>` (new Rust allow-list prefix; pure codec in
  `roster-runtime-draft.ts`, controller in `roster-document-store.ts`). Restored drafts keep their
  baseline; saving still goes through the existing three-way `mergeRosterConfig` against the
  current store. Save success, "Discard runtime draft" and "Reload stored runtime" clear both the
  in-window and native copies.
- Found during native acceptance: opening the editor right after a save used the parent's roster
  snapshot, which can still predate that save. The existing merge then correctly refused the
  user's next edit as "changed elsewhere". This was a latent timing race; extra native IPC from
  draft autosave made it reproducible. Without an in-window draft the editor now reads
  `agent-roster.read-customization` itself on open and keeps its fields and save button disabled
  ("Reading stored runtime…") until that read or the native restore completes.
- Other native iterations: one failure came from the existing test expecting the old recovery
  sentence (the copy now says saving merges with the current runtime); one came from the new test
  expecting a number where the draft keeps form text (numbers are converted on save). A temporary
  diagnostic that reports the stored native value on timeout was kept in the test.
- Checks: desktop **425 tests / 89 files PASS** (shared tree includes unrelated concurrent work);
  new `roster-runtime-draft.test.ts`. Typecheck **248 PASS**; Biome PASS; Rust fmt PASS; native
  Rust **21 tests PASS**.
- Native `--roster` on portable identity `45a1ed3344e1-344ee89c60b0`, bundled engine/checksums
  verified: **exit 0 / PASS**, including the full existing runtime save/merge/conflict flow,
  role-document drafts and the new runtime-draft reload restore plus explicit discard. The engine
  was built from the shared tree with another agent's uncommitted core/cli edits.
- Not covered: role-input durability, full application restart for runtime drafts, multi-window UI
  stress, full repository release/coverage, hosted CI and installed-app replacement.

## Durable roster role text inputs (2026-10-29)

- Unsent per-role teach, improve, instruction and capture text in `ProjectAgentRoster` is kept
  through `DurableFormDraft` under the project form key `roster-inputs` (new Rust allow-list
  literal). Only roles with typed text are stored; capture results are not inputs. On open, saved
  text fills roles that have no text in this window; persistence follows the input state, so the
  existing clears after successful actions also clear the native copy. A peer-window write asks
  for keep/use-saved.
- Checks: desktop **427 tests / 90 files PASS** (shared tree includes unrelated concurrent work);
  new `roster-input-draft.test.ts` (keep-only-typed rule, envelope refusal including prototype
  keys and size). Typecheck **249 PASS**; Biome PASS; Rust fmt PASS; native Rust **21 tests PASS**.
- Native `--roster` on portable identity `eb233c0c12d0-344ee89c60b0`, bundled engine/checksums
  verified: **exit 0 / PASS** on the first run. The existing cross-project unsent-instruction case
  now also confirms the acknowledged native copy, restores it after a real renderer reload and
  verifies that clearing the field removes the native copy. The engine was built from the shared
  tree with another agent's uncommitted core/cli edits.
- Not covered: the role-creation dialog, full application restart, multi-window UI stress, full
  repository release/coverage, hosted CI and installed-app replacement.

## Diff-focused skill draft review (2026-10-29)

- The skill draft review panels (older edits against a changed file, and peer-window conflicts)
  now reuse the existing bounded Myers `DiffPreview` instead of two full-text panes: changed lines
  with context, added/removed counts, unified/side-by-side modes and "Show entire file". The
  now-unused `.skill-draft-compare` styles were removed.
- Checks: desktop **427 tests / 90 files PASS**; typecheck **249 PASS**; Biome PASS.
- Native `--skills` on portable identity `236f5103eeb4-344ee89c60b0`, bundled engine/checksums
  verified: **exit 0 / PASS**. The draft scenario now also asserts the removed `## External change`
  line and the added `## Parked edit` line in the review. Inspected
  `skills/native-skill-draft-review.png`: the difference is visible without scrolling.

## Line-range file references in the composer (2026-10-29)

- `ComposerFileReference` gains an optional inclusive 1-based `lines` range. The desktop-owned wire
  contract lists `- "path" lines A-B`, adds one sentence that ranges mark the relevant section (read
  beyond them when needed) only when a range exists, and keeps the original read contract as the
  final line, so older messages still parse. One reference per file; the last range wins.
  `splitReferenceMessage` now returns `references` (with ranges) beside `paths`; reversed, zero,
  fractional or oversized ranges make the block untrusted. Stop/edit, queue copy and restore paths
  now keep ranges; saved-draft validation accepts only valid ranges.
- New `ComposerReferenceChips` shows `path:A-B` chips with a range editor and a bounded 40-line
  preview read through the real `files.read`, reporting binary/too-large files and ranges past the
  end of file. Sent user messages show the same labels.
- Checks: desktop **428 tests / 90 files PASS** (reference model test extended for range roundtrip,
  labels, reversed-range refusal and bounds); typecheck **250 PASS**; Biome PASS (three
  pre-existing CSS specificity warnings in `composer-resources.css`).
- Native `--composer` on portable identity `caaaf17d0999-344ee89c60b0`, bundled engine/checksums
  verified: **exit 0 / PASS** on the first run. The resource scenario sets lines 1-2 on README.md,
  previews the real lines, keeps the range across a tab switch (native draft), finds
  `- "README.md" lines 1-2` in the prompt received by the fixture provider and shows
  `README.md:1-2` in the sent message. All other composer scenarios still pass.
- Not covered: snippet references, choosing a range from the file viewer, full application restart
  with a ranged reference, multi-window stress, full release/coverage, hosted CI and installed-app
  replacement.

## File-viewer line references (2026-10-29)

- The session's file viewer gains "Reference in conversation". It maps the current selection to an
  inclusive line range (textarea offsets in edit mode via the new `selectionLineRange`, or the
  `data-source-line` rows of the selection in read mode), attaches it to the owning conversation
  (one reference per file; a new selection replaces that file's range) and returns to chat. With
  no selection the whole file is referenced. A line range over unsaved editor text is refused,
  because the conversation reads the file from disk. The button keeps the page selection on press.
- Checks: desktop **431 tests / 91 files PASS** (new `selection-line-range.test.ts`: offsets to
  lines, trailing-newline boundary, reversed and empty selections); typecheck **250 PASS**; Biome
  PASS.
- Native `--composer` on portable identity `939217fff5ca-344ee89c60b0`, bundled engine/checksums
  verified: **exit 0 / PASS** on the first run. The resource scenario opens the session Files
  view, selects README line 1 in the real viewer, references it, returns to chat with the draft
  text intact and a `README.md:1` chip, then continues with the chip range editor (1-2) and the
  provider-prompt assertion. All other composer scenarios still pass.
- Not covered: snippet references, the edit-mode path and the unsaved-text refusal natively (unit
  only for the offset mapping), full application restart, multi-window stress, full
  release/coverage, hosted CI and installed-app replacement.

## Durable roster role creation and per-project field controllers (2026-10-29)

- The roster role-creation form now uses `usePersistedFields` under the project form key
  `roster-create` (new Rust allow-list literal): it restores after a reload with a visible status,
  and creating a role (which resets the form) or emptying it clears the native copy.
- Fix found while wiring it: `usePersistedFields` cached controllers by form key alone, so a fixed
  key such as `requirement-resource-input:new` opened in two projects in one window would reuse
  the first project's storage. Controllers are now cached per storage object, then per key.
- Checks: desktop **431 tests / 91 files PASS**; typecheck **250 PASS**; Biome PASS; Rust fmt PASS;
  native Rust **21 tests PASS**.
- Native on portable identity `98cccb64fbb7-344ee89c60b0`, bundled engine/checksums verified:
  `--roster` **exit 0 / PASS** (new create-draft reload restore and clear, plus all roster
  scenarios) and `--sdd` **exit 0 / PASS** (requirement resource inputs after the controller-cache
  change). Both on the first run. The two-project collision itself has no native case.
- Not covered: full application restart, multi-window stress, full release/coverage, hosted CI and
  installed-app replacement.

## Virtualized file tree and paged folder listing (2026-10-29)

- The Files directory tree is now `FileTreeView`: it flattens the expanded tree (or the search
  matches with their ancestors) in one pass and mounts only the rows in view plus overscan.
  Rows announce `aria-setsize`/`aria-posinset`; arrows, Home and End move by row position across
  the whole tree, scrolling the target into the window before focusing it.
- The folder listing beside the tree renders 200 entries at a time with a "Show N more · M not
  shown" control; a new folder, search or sort starts again at the first page.
- Checks: desktop **435 tests / 92 files PASS** (new `file-tree-rows` unit tests, including a
  20,000-entry single-pass case); typecheck **252 PASS**; Biome PASS on the changed files.
- Native `--files` on portable identity `38767aa2f284-344ee89c60b0`, bundled engine/checksums
  verified: **exit 0 / PASS** on the first run. The new scale scenario creates 3,000 files in one
  folder: 35 tree rows mounted, folder listing 200 then 400 rows after paging, End reaches the
  last row of the whole tree, Home returns, and search for the deepest file keeps only matches.
  The engine bundle was built from the shared tree and may include other in-progress core/cli
  edits.
- Not covered: very deep (not wide) trees, trees whose engine listing itself is truncated,
  screen-reader announcement checks, full application restart, full release/coverage, hosted CI
  and installed-app replacement.

## Quoted snippet references (2026-10-29)

- The session file viewer gains "Quote selection": the selected text itself (editor or read-only
  viewer, mapped from the rendered lines back to file offsets) is attached as a reference with a
  `snippet`, bounded to 8,000 characters (larger selections are refused with a message, never
  truncated). Line numbers are kept only while the text matches the disk; unsaved editor text can
  be quoted without them. The wire line is `- "path" lines A-B snippet "<JSON string>"` plus a
  note that the file on disk may differ; parsing refuses blank or oversized quotes, and saved
  composer drafts validate the field. Chips show a short summary and a quote view with
  "Reference whole file instead". One reference per file still applies.
- The changes landed inside the concurrent release commit `5d3381d1f` (made by another session
  while this increment was uncommitted); the history was left as is.
- Checks: desktop **440 tests / 93 files PASS** (new `snippet-references` tests: round trip with
  quotes, newlines and reference syntax inside the snippet, refusal of blank/oversized quotes,
  labels, offset mapping, editor quoting with and without unsaved text); typecheck **253 PASS**;
  Biome PASS on the changed files (one pre-existing `aria-label` warning on the range preview).
- Native on portable identity `db684e710b9b-a8c846e0049d`, bundled engine/checksums verified:
  `--composer` **exit 0 / PASS** on the first run: line 1 is selected in the real read-only viewer,
  quoted, shown in the quote view, and the provider prompt carries
  `- "README.md" lines 1-1 snippet "<line 1>"` with the snippet note; the human bubble shows the
  quote label. `--files` failed once at the existing git-hunk step ("Hunks refresh after staging
  timed out", unrelated code path) and passed on an unchanged rerun with the same bundle; the
  timeout is undiagnosed.
- Not covered: native quoting from the editor and from unsaved text (unit only), multi-line DOM
  selections in the viewer, full application restart, full release/coverage, hosted CI and
  installed-app replacement.

## Restart-safe mailbox compose drafts (2026-10-29)

- The project mailbox draft store now writes the unsent message to the native project form
  `mailbox-compose` (new Rust allow-list literal) through `DurableFormDraft` with a versioned,
  bounded envelope (`version: 1`, the seven draft fields only; body up to 200,000 characters,
  other fields up to 2,000; foreign shapes are refused). An empty window adopts the saved draft
  and says so; a window that already holds typed text keeps it. The saved copy is removed only
  after the engine confirms the send (newer edits are kept) or when the draft is discarded; a
  failed send keeps both. A version saved by another window stops autosave until the user keeps
  this window's message or uses the saved one. Load and save failures are shown with a retry.
- Checks: desktop **445 tests / 94 files PASS** (new `mailbox-draft-durable` tests: restart
  restore, failed then confirmed send, edits during a pending send, typed-before-load, both
  review choices including edits typed during review, envelope refusal); typecheck **254 PASS**;
  Biome PASS; Rust fmt PASS; native Rust **21 tests PASS** (allow-list and project isolation).
- Native on portable identity `83bf57d21b2c-b9af8f76b4a5`, bundled engine/checksums verified:
  `--mailbox` **exit 0 / PASS**: the refused broadcast draft is read back from native storage,
  restored after a renderer reload with its type and body, and the stored copy is gone after the
  confirmed send. `--roster` **exit 0 / PASS** (shared allow-list change). Both on the first run.
  The engine bundle was built from the shared tree and may include other in-progress edits.
- Not covered: the two-window review natively (unit only), a full application process restart
  for this form, full release/coverage, hosted CI and installed-app replacement.

## Restart-safe automation job drafts (2026-10-29)

- Unsaved automation job drafts (per job id, plus the new-automation draft) are now written to the
  native project form `automation-drafts` (new Rust allow-list literal) through `DurableFormDraft`.
  The envelope is versioned and bounded (50 drafts, 1 MB); a job draft is accepted only under its
  own job id and a new draft never carries a saved record. A new window restores the job that was
  open and says so; the other drafts return when their job is opened. Nothing is written until
  the saved drafts have been merged, so loading never erases them. A draft is removed after its
  engine save succeeds or after "Discard draft / reload saved". Another window's newer version
  stops autosave until this window's drafts or the saved ones are chosen. A draft whose job was
  saved again since it started now shows a stale-revision warning before the engine refuses
  the save.
- Checks: desktop **447 tests / 95 files PASS** (new `automation-draft` tests: project-scoped
  projection as a copy, round trip, refusal of foreign/mismatched/prototype/oversized envelopes);
  typecheck **256 PASS**; Biome PASS; Rust fmt PASS; native Rust **21 tests PASS**.
- Native on portable identity `32ceed56aeb1-b9af8f76b4a5`: `--automation` **exit 0 / PASS** on the
  first run. Both projects' drafts are read back from native storage separately; after a renderer
  reload the open Alpha job draft is restored with its notice and the new-automation draft
  returns; the existing stale-save refusal still holds; the explicit discard removes the job
  draft from storage. The engine was **not rebuilt** for this run: `build:engine` failed on
  another session's uncommitted `packages/webui-server` change (type errors in
  `conversation-operations.ts`), so the run reused the previous bundled engine `b9af8f76b4a5`
  (this change has no engine part).
- Not covered: the two-window review natively (unit-level behaviour comes from the shared
  `DurableFormDraft`), unapplied environment dialog text (durable only after Apply moves it into
  the job draft), a full application process
  restart, full release/coverage, hosted CI and installed-app replacement.

## Bulk move and delete in the Files folder listing (2026-10-29)

- The folder listing gains "Select items" (rows become toggle buttons with `aria-pressed`) and
  Ctrl/Cmd-click picking outside that mode. A toolbar shows the count with "Move selected…",
  "Delete selected…" and "Clear selection". The dialog lists the items, drops those already
  inside a selected folder, refuses items with unsaved editor text and moving a folder into
  itself, keeps dot-folders in the destination (`.github`), and runs one existing engine
  operation (`files.move` / `files.delete`) per item in order. Failures are recorded and the rest
  still run; "Stop after current item" leaves the remainder unattempted; the notice states
  exactly what moved or was deleted, failed or was not attempted. There is no multi-item
  atomicity. Open documents, the active file and the current folder follow moved items; the
  single rename/move/delete actions now share the same helpers.
- Checks: desktop **451 tests / 96 files PASS** (new `file-bulk` tests: ancestor folding,
  relocation, destination normalisation, failure recording, stop); typecheck **258 PASS**;
  Biome PASS on the changed files.
- Native `--files` on portable identity `f90534a62d27-b9af8f76b4a5`: **exit 0 / PASS** on the first
  run. Two files picked in selection mode are moved into another folder and checked on disk; a
  Ctrl-clicked file is deleted and checked on disk; the tree-scale and all existing file
  scenarios still pass. The engine was **not rebuilt**: `build:engine` still fails on another
  session's uncommitted `packages/webui-server/src/server/conversation-operations.ts` type
  errors, so the run reused bundled engine `b9af8f76b4a5` (this change has no engine part).
- Not covered: the unsaved-text and into-itself refusals natively (UI logic only), a failing item
  in a native batch, stop mid-run, and search-mode selections across folders.

## Restart-safe session model plan drafts (2026-10-29)

- Unsaved edits in the session "Agent model plan" dialog are written to a new native session
  draft part `plan` (`draftplan:<session>` settings row, revision-checked through the existing
  `draft.save` compare-and-set; new trusted read `draft.plan`; object-only, 512 KiB limit; an
  empty value removes it). The envelope keeps the plan together with the engine plan it was
  edited from, and re-checks the plan with the same projection used for engine replies.
- On open, a draft whose base still equals the engine plan is restored with a notice. A draft
  edited from an older plan is not applied: the dialog shows the current plan and offers
  "Use my older draft" or "Discard saved draft". Saving (verified readback), "Discard plan and
  reload" and "Discard plan and close" remove the stored draft; another window's version stops
  autosave until a choice is made. Draft storage starts only after the engine plan was read.
- Checks: desktop **453 tests / 97 files PASS** (new `session-agent-plan-draft` envelope tests);
  typecheck **260 PASS**; Biome PASS; Rust fmt PASS; native Rust **21 tests PASS** (the session
  draft test now covers plan object-only refusal, CAS conflict, per-session isolation and
  removal).
- Native `--composer` on portable identity `3335d8e24b8f-b9af8f76b4a5`: **exit 0 / PASS** on the
  first run. A lane label edit is read back from `draft.plan`, survives a renderer reload with
  the restore notice, and after the engine plan changes the older draft is offered instead of
  applied and is removed by "Discard saved draft"; all existing plan, composer and resource
  scenarios still pass. The engine was **not rebuilt**: `build:engine` still fails on another
  session's uncommitted `packages/webui-server/src/server/conversation-operations.ts`, so the
  run reused bundled engine `b9af8f76b4a5` (this change has no engine part).
- Not covered: "Use my older draft" and the two-window review natively, session deletion
  cleanup of the stored part (like the other session draft parts, it is not removed), full
  application restart, full release/coverage, hosted CI and installed-app replacement.

## Code paste hint with wrap and undo (2026-10-29)

- Pasting multi-line text into the composer that is mostly code-shaped (at least two non-empty
  lines, 60% code-like, no fence of its own, caret not inside an open fence) shows a hint. The
  paste happens normally; nothing changes until "Wrap in code block" is chosen. The fence is
  longer than any backtick run in the text, placed on its own lines, and names a language only for
  unambiguous JSON, Python, Rust, Go or shell. "Undo wrap" restores the exact previous draft while
  the draft still equals the wrapped result; editing the pasted text or dismissing removes the
  hint.
- Defect found by the native run: Windows clipboards supply CRLF while the textarea stores LF, so
  the "pasted text is still in place" check never matched and no hint appeared. Clipboard text
  is now normalised like the textarea before comparison (unit-tested).
- Checks: desktop **459 tests / 98 files PASS** (new `paste-code` tests: detection, language,
  prose/single-line/fenced refusal, fence state, CRLF normalisation, wrap range, fence length);
  typecheck **262 PASS**; Biome PASS on the changed files.
- Native `--composer` on portable identity `4cec30a177b8-29621d686286`, bundled engine/checksums
  verified (engine rebuilt from the shared tree): the first run **failed** on the CRLF defect
  above; after the fix **exit 0 / PASS**. A real system-clipboard paste of Python shows the
  hint, leaves the paste unchanged, wraps it as a `python` fence, undoes back to the exact paste,
  and a prose paste shows no hint. The test writes the system clipboard, like the existing
  copy/paste scenario.
- Not covered: paste replacing a selection natively, dismiss natively, very large pastes and
  non-Windows clipboards.

## Prompt journal month filter, window notice and export (2026-10-29)

- The prompt journal gains a month filter (the engine's existing `month` bound), so older history
  is reached month by month and narrowed further by date. When an engine read returns a full
  newest-N window for a category, the footer states that older entries exist and were not
  loaded. "Export JSONL" downloads the visible entries exactly as the engine returned them;
  "Export Markdown" writes a readable document whose prompt text is fenced with a fence longer
  than any backtick run, and records the scope, filters, search and any window truncation.
- Not implemented, by design: cursor paging past the newest window. `PromptJournalFilter` has no
  `before` bound, and adding one is a Core change that the snapshot hook blocks while another
  session's uncommitted `packages/core` work exists. Each engine read still scans the selected
  month/day files.
- Checks: desktop **462 tests / 99 files PASS** (new `journal-export` tests: JSONL round trip,
  fencing, metadata line, file name); typecheck **263 PASS**; Biome PASS on the changed files.
- Native `--composer` on portable identity `11c43f0c9ad3-5e3cca867eec`, bundled engine/checksums
  verified (engine rebuilt from the shared tree, which may include other in-progress edits):
  **exit 0 / PASS** on the first run. The current month shows the recorded prompt, `2000-01`
  shows the empty state, clearing restores it; JSONL and Markdown downloads land on disk, the
  JSONL lines are this session's engine records including the real recorded prompt, and the
  Markdown starts with the title and fences that prompt.
- Not covered: the truncation notice natively (needs more than 100 recorded prompts), very large
  journals, and project-scope exports.

## Prompt journal older-page loading (2026-10-29)

- Core: `PromptJournalFilter` gains an inclusive `until` timestamp. `getPromptJournalEntries`
  applies it per entry and, because the recorder names `<YYYY-MM>/<YYYY-MM-DD>` directories from
  the entry's own UTC timestamp (the only writer), skips month/day directories outside both
  `since` and `until` instead of reading them. The WebUI server passes the filter through
  unchanged; the core public API snapshot is refreshed by the pre-commit hook.
- Desktop: the journal reads 100 entries per category and keeps one cursor per category (its
  oldest returned timestamp while its page was full). "Load older entries" requests the next page
  of each category that has one, de-duplicates the inclusive bound by id, and stops a category
  that returns nothing new, so a host that ignores `until` cannot loop. Per-category cursors stop
  a sparse category from jumping a dense one past entries it has not returned. "Load a larger
  window" is removed; it re-read the newest window and discarded loaded older pages.
- Checks: new core `prompt-journal-paging` tests (paging across days and months with the
  inclusive bound, `since`+`until` together) plus the existing journal and recovery tests:
  **10 PASS**; desktop **465 tests / 100 files PASS** (new `journal-paging` tests); typecheck
  **264 PASS**; Biome PASS on the changed files; engine build (including declaration emit) PASS.
- Native `--composer` on portable identity `d88dbb062ed2-85f80316bf28`, bundled engine rebuilt
  from the shared tree with this change: **exit 0 / PASS** on the first run. 150 prompts seeded
  for this session in a January directory make the first page full; the footer reports older
  entries, one "Load older entries" page reaches the oldest seeded prompt, and the notice
  disappears once nothing older remains.
- Not covered: journals spanning many thousands of files, project-scope paging natively, and the
  older-host path (unit only).

## Refinement reviews kept across restart (2026-10-29)

- A completed refinement review (the refiner's refined/English text and provenance, the chosen
  version and any edits, plus the original, delivery mode, draft-at-open and fresh-context
  choice) is written to a new native session object part `refine` (`draftrefine:<session>`,
  4 MiB, object-only, revision-checked). The Rust object-part support added for model plans is
  generalised: one `draft.object` read with an explicit part replaces `draft.plan`. Only the
  reviewable reply fields are persisted.
- After a restart the composer offers "A refined prompt from … is waiting for review" with
  "Review refined prompt" (reopens it without a new refiner request) and "Discard refined
  prompt". The saved review is removed after Apply, a successful send, Keep original or the
  discard; a failed send keeps it. Closing a new request before its reply leaves an older saved
  review untouched. A request still waiting for the refiner cannot survive a restart.
- Found by the native run: sending immediately after a reload was refused while session history
  was syncing ("The session history is still syncing"), and the refinement error repeated "Your
  draft is kept." twice. "Approve & send" now shows "Syncing history…" and stays disabled until
  history is synced, and the suffix is added only when missing.
- Checks: desktop **468 tests / 101 files PASS** (new `refinement-draft` tests); typecheck
  **266 PASS**; Biome PASS on the changed files; Rust fmt PASS; native Rust **21 tests PASS**
  (refine part revision, unknown part refusal).
- Native `--composer` on portable identity `14c006b436ad-000e11e0b0af`, bundled engine
  `000e11e0b0af` built from the shared tree: the first run **failed** on the history-sync refusal
  above (diagnosed with a test that now reports the dialog's alert text); after the fix **exit 0
  / PASS**. The edited English review is read back from `draft.object`, restored after a renderer
  reload with its edit and chosen version and no extra refiner call, sent, and removed from
  storage; the attachment and topic-boundary refinement scenarios in the same scope still pass.
- Not covered: two-window review conflicts natively, discard natively, full application restart.

## Refinement comparison with the original (2026-10-29)

- The refinement review gains "Compare with original": a word-level comparison (words and the
  whitespace between them, so both texts are reproduced exactly) of the selected or edited
  version against the original draft, with added/removed word counts. The comparison trims the
  common prefix/suffix and is bounded (3,000 tokens per side and a 1M-cell table for the changed
  middle); larger texts show a message instead of stalling. A note marks versions that include
  the reviewer's own edits.
- Checks: desktop **471 tests / 102 files PASS** (new `word-diff` tests: exact reconstruction,
  marked words, identical input, size refusals); typecheck **268 PASS**; Biome PASS on the
  changed files.
- Native `--composer` on portable identity `5ba6874b09da-000e11e0b0af` (frontend-only change,
  bundled engine `000e11e0b0af` reused): **exit 0 / PASS** on the first run. After the real
  refiner reply, the comparison shows added words and the shared text; all refinement, restore,
  attachment and topic-boundary scenarios in the scope still pass.
- Not covered: the size-refusal message natively and screen-reader announcement of `ins`/`del`.

## Validated context editor for whole-message removals (2026-10-29)

- The context panel gains "Edit context…": the engine's `context.editor.open` snapshot is listed
  with role, preview, token estimate and warnings per message. Choosing a user message also
  removes the assistant replies the engine pairs with it (shown as such). "Check removal" sends
  the exact proposal (remaining messages plus the removal plan, against the snapshot revision)
  to `context.editor.validate` and shows the before/after message and request-token metrics,
  the protocol-repair preview, warnings, errors or a revision/run conflict. "Remove N messages"
  is enabled only after a passing check for the same selection; the panel then re-reads the
  snapshot. The transcript on disk is unchanged. Range edits inside a message are not offered.
- Engine defect found by the native run: `context.editor.validate` and `context.editor.apply`
  were missing from the session route's reply correlation, so their replies carried no
  `requestId` and a desktop request could never settle (the engine had actually accepted the
  plan). `packages/webui-server/src/server/session-routes.ts` now correlates both, with
  `context.editor.validation` as a reply type; a successful apply settles on the correlated
  `key.operation_result` while `context.editor.applied` stays a broadcast. New
  `session-route-correlation` case: **FAIL** on the previous file, **PASS** with the fix. The
  desktop also treats a refused plan (a rejected request carrying `ok: false`) as a validation
  result instead of a generic error.
- Checks: desktop **474 tests / 103 files PASS** (new `context-editor-model` tests); webui-server
  correlation/session-route/dispatcher/context tests **77 PASS**; a local proof against the real
  `validateContextEditorProposal` accepted the desktop proposal (4 → 2 messages); typecheck
  **270 PASS**; Biome PASS on the changed files.
- Native `--composer` on portable identity `8c112691755c-5390544472ff`, bundled engine rebuilt
  with the fix: earlier runs **failed** (first on a `role` that hid the validation region — a
  desktop markup mistake — then on the missing correlation above); with both fixes **exit 0 /
  PASS**. The oldest user turn is selected, apply stays disabled until the engine check passes,
  the check reports "Valid", the removal applies and `context.debug` shows exactly that many
  fewer messages; the existing inspector, repair and clear steps still pass.
- Not covered: conflict and run-active refusals natively, protocol-repair cases with tool
  pairs, very large contexts, and the WebUI editor (its listeners are not request-correlated;
  the added `requestId` is additive).

## Context residency and retention in the context panel (2026-10-29)

- Status: natively verified; committed in `1b0902159` with `--no-verify` (approved by the user),
  because the Core API snapshot hook refused while another session's `packages/*` edits were
  unstaged. Files: `context-residency-model.ts`, `ContextResidency.tsx`, the
  `SessionContextPanel.tsx` hook-up and their tests.
- The context panel shows two engine snapshots `context.debug` already returned: the last
  request's cache layout (provider/model, verdict, estimated total, share the layout allows from
  cache, one meter per cache lane, segments with lane and count, cache breakers, whether the next
  request keeps the history prefix, and provider-reported cache reads only when they arrived) and
  what the next compaction keeps (protected turns, elision candidates, compactable, elided and
  digest classes with message/token counts). Labels come from Core's dependency-free
  `@wrongstack/core/utils/residency-labels`, the same vocabulary as the CLI, TUI and WebUI.
  Shapes the view cannot read are not drawn; it says the engine did not report them.
- Checks: desktop **477 tests / 104 files PASS** (new `context-residency-model` tests); typecheck
  **272 PASS**; Biome PASS on the changed files.
- Native `--composer` on portable identity `88e762189658-5390544472ff`, bundled engine built from
  the shared tree: **exit 0 / PASS** on the first run. After real turns the engine reports both
  snapshots; the panel shows three lane meters and the reported provider/model, and the retention
  section.
- Not covered: providers without prompt caching natively, cache breakers natively, and the
  screen-reader reading of the meters.

## Unapplied automation environment edits kept per job (2026-10-29)

- Commit `87f9f2a24`. The environment dialog writes its unapplied edits, together with the
  environment they were made from, to a native project form keyed per job
  (`automation-environment:<sha256 of project and job id or @new>`, new Rust hashed-key prefix),
  so jobs never overwrite each other. Reopening the dialog restores them with a notice when the
  job's environment and image are unchanged; edits made from a different environment are
  offered ("Use unapplied edits" / "Discard them") rather than applied. Applying the environment
  to the job draft or "Discard environment changes" removes the stored copy. The envelope is
  versioned and bounded (512 KiB, 100 rows per list, fixed field types).
- Checks: desktop **480 tests / 105 files PASS** (new `automation-environment-draft` tests:
  round trip, malformed refusal, per-project/per-job keys); typecheck **274 PASS**; Biome PASS;
  Rust fmt PASS; native Rust **21 tests PASS** (hashed key accepted, plain id refused).
- Native `--automation` on portable identity `ea9cb251c8f9-5390544472ff` (bundled engine
  `5390544472ff` reused; no engine change): **exit 0 / PASS** on the first run. The dialog's
  edits are read back from native storage, survive a renderer reload together with the new
  automation draft, are restored with the notice (setup commands and port), and leave storage
  after Apply; all existing automation scenarios still pass.
- Not covered: the changed-environment offer natively, discard natively, existing-job keys
  natively.

## BTW read and handled receipts (2026-10-29)

- Commit `e305a605a`. When a BTW note is saved during a run, the
  composer captures its mailbox id (`mailbox.sent` → `messageId`). A collapsed "BTW notes · N"
  list above the queue follows each note sent from this window: "Saved · not read yet", "Read by
  the leader" with reader names, "Handled" (completed), or "No longer in the recent mailbox" when
  the record is not in the latest 200. Receipts are re-read when the list opens, on mailbox
  events and on demand. Mailbox records carry no session, so only ids captured in this window are
  tracked (50 per session); the list does not survive a restart.
- Checks: desktop **483 tests / 106 files PASS** (new `btw-receipts` tests: per-session bounded
  store, receipt states, captured id from a BTW sent during a run); typecheck **276 PASS**; Biome
  PASS on the changed files.
- Native `--composer` on portable identity `f7f752804657-5390544472ff` (bundled engine reused):
  **exit 0 / PASS** on the first run. The BTW sent during a held provider turn appears in the
  list with a receipt read from its real mailbox record, and "Handled" is shown exactly when that
  record is completed.
- Not covered: read and handled transitions natively (the held turn does not read the note),
  multiple windows, restart.

## Find and replace in the file editor (2026-10-29)

- Commit `bfb3a536c`. Ctrl/Cmd+F in the file editor opens a find and replace bar: literal
  matching (regex characters are literal), optional match case, match count and position,
  Enter / Shift+Enter or buttons for next/previous (selects the match in the editor, wrapping),
  Replace (the selected match) and Replace all with "Undo replace all" while the text is
  unchanged since. Replacing edits only the editor text; Save still writes the file and the
  existing draft and version-bound save rules apply. Matching stops at 10,000 matches and
  Replace all then refuses with a message instead of stalling.
- Checks: desktop **486 tests / 107 files PASS** (new `editor-find` tests: literal and case
  matching, caret navigation with wrap, literal replacement including `$&`, capped refusal);
  typecheck **278 PASS**; Biome PASS on the changed files.
- Native `--files` on portable identity `ee5983cfb00c-5390544472ff` (bundled engine reused):
  **exit 0 / PASS** on the first run. In a saved file, Ctrl+F finds the one match, Replace all
  changes only the editor text (the file on disk is unchanged), Undo restores it exactly and
  Escape closes the bar; all existing file scenarios still pass.
- Not covered: Replace and next/previous natively, very large files, and the read-only viewer
  (find is offered in edit mode only).

## Catalog details in the model picker (2026-10-29)

- Commit `5ffe57c43`. Every model picker row (session model, refiner, agent plan, roster and
  automation pickers share `ProfileModelPicker`) shows one line of known catalog facts: context
  window, output limit, input/output price per 1M tokens, capabilities (vision reads as
  "images") and a non-active status such as "deprecated". Unknown facts are left out rather
  than shown as zero; a catalog price of 0 / 0 reads "no catalog price"; malformed values in
  the reply are dropped.
- Engine fix (committed with the residency work in `1b0902159`, `--no-verify` approved by the
  user):
  `packages/webui-server/src/server/provider/catalog.ts` now lists a saved custom model's
  output limit in `provider.models`; the enrichment fallback kept its context window but dropped
  `maxOutput`. RED then GREEN in `packages/webui-server/tests/provider-models-custom-limits.test.ts`
  (an unknown output limit stays absent); 87 related webui-server tests and its typecheck PASS.
- Checks: desktop **489 tests / 108 files PASS** (new `model-picker-details` tests); typecheck
  **279 PASS**; Biome PASS on the changed files.
- Native `--composer` on portable identity `3726782d27de-eb7323dfffaf` (rebuilt engine with the
  fix): **exit 0 / PASS**. The refiner picker row of a custom model saved with 128,000 context
  and 16,000 output reads "128K context · 16K output …"; all existing composer scenarios pass.
  The native assertion is committed together with the engine fix.
- Not covered: catalog prices natively (the local fixture provider has none), and side-by-side
  model comparison.

## Reply threads and resolution for Git review notes (2026-10-29)

- Commit `7d4cfe99b`. Each saved review note in Changes & review can carry replies (up to 50,
  each with its time) and be resolved or reopened. Resolved notes are struck through, hidden
  unless "Show resolved" is ticked, counted separately in the tray header and left out of the
  review sent to the conversation or copied. Notes are saved as version 2 under the same
  project key with the existing revision check; version 1 notes still load and are written
  back as version 2 on the next change. An older desktop build reading a version 2 collection
  shows the existing "unsupported format" error rather than dropping notes. A failed save keeps
  the typed reply. The tray moved out of `FileWorkspace.tsx` into `ReviewNotesTray.tsx`.
- Checks: desktop **493 tests / 109 files PASS** (new `review-notes-discussion` tests: reply and
  resolve helpers, reply limit, version 1/2 parsing and malformed discussions, review text
  without resolved notes); typecheck **280 PASS**; Biome PASS on the changed files.
- Native `--files` on portable identity `221529278f70-eb7323dfffaf`: **exit 0 / PASS** on the
  first run. A reply is added and listed, resolving hides the note and reads "1 open review
  notes · 1 resolved", the stored collection is version 2 with the reply and the resolved flag,
  both survive a reload, "Show resolved" shows the thread and Reopen returns it to open; the
  peer-conflict scenario before it still passes.
- Not covered: reply editing or deletion, multiple authors (the notes are local to this
  desktop), and the reply limit natively.

## Bulk rename by find and replace in names (2026-10-29)

- Commit `1ae5a0ba7`. Picked folder-listing items gain "Rename selected…": literal find and
  replace in each item's name (never its folder), optional match case, and a preview of every
  new name. The batch does not start while any name is invalid (empty, `.`/`..`, a path
  separator), two items would reach the same name (compared without case), or a new name equals
  another selected item (swap or chain). Items inside a selected folder go with that folder;
  unchanged names are counted. Each rename is one `files.rename`; the engine refuses an existing
  target, which is reported per item and never overwritten. Open editors follow renamed paths.
- Checks: desktop **497 tests / 110 files PASS** (new `file-bulk-rename` tests: names only,
  literal and case handling, invalid names, collisions and swaps, empty find); typecheck **280
  PASS**; Biome PASS on the changed files.
- Native `--files` on portable identity `021db18a9a8b-eb7323dfffaf`: **exit 0 / PASS** on the
  first run. Three picked files are renamed `-old` → `-new`; two change on disk and the third is
  refused because `f-new.txt` exists, whose content is unchanged; the summary reads
  "Renamed 2 of 3 items. Failed: bulk-ops/f-old.txt (…)" and the refused item stays selected.
- Not covered: bulk copy (the engine has no copy command), regex or numbering patterns, and an
  atomic multi-item contract.

## Side-by-side model comparison (2026-10-29)

- Commit `64d3d7688`. Every model picker offers "Compare models": in this mode a row click
  picks or unpicks the model (two to four, a fifth is refused with a message) without
  switching, and "Show comparison" lays out context, output, input and output price per 1M,
  every reported capability and a non-active status in one table. Unknown facts read
  "Unknown" and are never estimated; the largest limit or lowest price is highlighted only
  when at least two known values differ. "Use <model>" in the table goes through the same
  policy-checked switch as a row click. Changing provider or refreshing clears the picks.
- Checks: desktop **500 tests / 111 files PASS** (new `model-comparison` tests: alignment,
  best marks with unknown and equal values, status row, pick limit); typecheck **282 PASS**;
  Biome PASS on the changed files.
- Native `--composer` on portable identity `fd23bb4150b2-eb7323dfffaf`: **exit 0 / PASS**. In
  the session model picker, picking the fixture and alternate models for comparison leaves the
  engine model unchanged, the table lists both in order with the alternate's Tools row "Yes",
  and "Use" on the alternate switches the session; all existing composer scenarios pass.
- Not covered: catalog prices natively (the fixture provider has none), more than one
  provider in one comparison.

## BTW receipts across restarts (2026-10-29)

- Commit `ae0ece5a7`. BTW notes sent from a project session are now saved on this desktop
  under a hashed project form key per session (`btw-receipts:`, newly allowed in the native
  registry with a Rust test), so the receipt list survives a renderer reload or app restart.
  The list is append-only: a save that lost a revision race re-reads, merges by message id and
  retries (up to three times) instead of overwriting the other window; notes recorded while
  the saved list is loading are kept and written back. Load and save failures are shown in the
  receipt list; the note stays visible in this window. Read/handled state is still read live
  from the mailbox and is not stored.
- Checks: desktop **505 tests / 112 files PASS** (new `btw-receipts-persistence` tests:
  restart restore, early note before load, two-window merge, visible save failure, malformed
  envelopes and per-session keys); typecheck **282 PASS**; Biome PASS; Rust fmt and **21 tests
  PASS**.
- Native `--composer` on portable identity `e12dadc0b489-eb7323dfffaf` (native host rebuilt):
  **exit 0 / PASS**. After the renderer reload in the queue scenario the BTW list still reads
  "BTW notes · 1" and the receipt resolves from the mailbox. Only this hunk of
  `native-composer.mjs` was committed; the held model-picker assertion stays uncommitted.
- Not covered: a full app restart natively (the reload drops all renderer state), and
  sessions without a project (they keep the in-memory list).

## Chronicle timeline export (2026-10-29)

- Commit `0114d1fed`. The Chronicle timeline header offers "Export Markdown" and "Export JSONL"
  for the events currently loaded. JSONL writes each event exactly as the engine returned it;
  Markdown writes a table of time, event type, title, subject and outcome, with recorded text
  escaped (pipes, line breaks, backticks) so it cannot alter the document. The export header
  states loaded versus matching events and the applied filters, and the notice says when older
  events were not loaded; nothing extra is fetched.
- Checks: desktop **508 tests / 113 files PASS** (new `chronicle-export` tests: exact JSONL,
  table escaping and fallbacks, file names); typecheck **283 PASS**; Biome PASS.
- Native `--chronicle` on portable identity `738160d79728-eb7323dfffaf`: **exit 0 / PASS**. The
  real downloads contain exactly the loaded event count in JSONL (every event with an id) and
  in Markdown table rows; the insights scenario still passes.
- Not covered: exporting the lineage graph, prompt-manifest inspection, and exports larger
  than the loaded pages.

## Branch and merge lanes in repository history (2026-10-29)

- Commit `e9456b164`. The commit list draws a lane graph from each loaded commit's parents:
  a commit keeps the lane waiting for it and hands it to its first parent, other parents of a
  merge get their own lane (or join one already waiting), and lanes that wait for the same
  commit converge where a branch forked. Parents outside the loaded pages continue to the
  bottom; more than 10 lanes are clipped. Merge commits use a filled marker. A search filters
  rows, so it shows the previous plain markers instead of misleading lanes.
- Checks: desktop **512 tests / 114 files PASS** (new `git-graph` tests: linear history, merged
  branch with fork convergence, unrelated tips and parents outside the page, repeated merges
  into a waiting lane); typecheck **285 PASS**; Biome PASS.
- Native `--files` on portable identity `9d9127b3aa54-eb7323dfffaf`: **exit 0 / PASS**. A real
  side branch merged with `--no-ff` shows the merge marker, the first parent in lane 0, the
  side commit in lane 1 and a two-lane row; searching removes the graph; the earlier
  rename/rename branch fixture also renders its own lane. All existing file scenarios pass.
- Not covered: very wide histories, octopus merges natively, and lane continuity across
  "Load older commits" boundaries beyond the recomputation over all loaded commits.

## Batch termination of session processes (2026-10-29)

- Commit `072356f33`. Running, unprotected processes in the session Processes view can be
  picked (per row or "Select all running" over the visible rows) and terminated together after
  a review that lists every picked PID and command. Picks are keyed by PID and start time, so a
  reused PID never inherits a pick; picks that exit or become protected drop out of the
  selection. On confirm the list is re-read once, each pick still the same running,
  unprotected process gets its own `process.kill` with its start time, and the summary states
  acknowledged, failed and not-sent (exited, changed, protected) processes separately.
- Checks: desktop **515 tests / 115 files PASS** (new `session-process-batch` tests: fresh-list
  split including a reused PID, keys and eligibility, summary wording); typecheck **285 PASS**;
  Biome PASS.
- Native `--processes` on portable identity `f59beed5d86b-eb7323dfffaf`: **exit 0 / PASS**. The
  single-process review still keeps the process running when declined. The real termination now
  goes through the batch path: pick, review list, "Keep processes running" (still running),
  then confirm; the summary reads "Termination acknowledged for 1 of 1 processes.", the
  registry drops the PID and the OS process actually exits. The single-process confirm button
  is no longer exercised natively (it sends the same `process.kill`).
- Not covered: several real processes in one batch (the fixture starts one), and a process
  changing between review and send natively.

## Code Assist edit comparison and restore (2026-10-29)

- Commit `2f6fc0b21`. Before an editing Code Assist run ("Implement a fix" or a question with
  "Allow changes to project files"), the panel reads the target file. When the run finishes,
  "Changes from this run" shows that file as it was before the run next to its current content
  (or says it is unchanged) and offers "Restore content from before this run". The restore uses
  the version-bound save: it writes only when the disk still holds exactly the content shown,
  otherwise nothing is written and the panel says so. A binary or unreadable file is reported
  instead of compared. Only the target file is captured; the note points to the working tree
  for others. The snapshot lives in the open panel only.
- Checks: desktop **515 tests / 115 files PASS** (the restore reuses the tested
  `saveFileVersion`; no new unit test); typecheck **286 PASS**; Biome PASS.
- Native `--composer` on portable identity `2f18cdcee5cf-eb7323dfffaf`: **exit 0 / PASS** on the
  first run. The fixture provider now answers `[native-code-assist-edit]` with a real `write`
  tool call (the engine offers the tool only to editing runs). The file on disk changes, the
  comparison shows the new line, a restore over a newer disk edit is refused and leaves that
  edit in place, and after putting the run's content back the restore writes the original
  bytes exactly.
- Not covered: edits to files other than the target, a full app restart between run and
  restore, and real-model edit quality.

## Finding files open at their recorded line (2026-10-29)

- Commit `059e01801`. Dead-code findings and Chimera finding locations now pass their recorded
  line when opening the file: the project file target carries an optional line, and the file
  manager opens the file scrolled to and marking that source line through the existing
  search-match reveal. Findings without a line, and every other "open file" link, behave as
  before (the line is reset with each target).
- Checks: desktop **515 tests / 115 files PASS**; typecheck **286 PASS**; Biome PASS.
- Native `--chimera` on portable identity `f9226fb1cb44-eb7323dfffaf`: **exit 0 / PASS**. The
  recorded finding at `README.md:1` opens the file with line 1 marked, and the review reopens
  for the rest of the scenario. Native `--files` on the same identity: the first run timed out
  waiting for a merge-conflict dialog to close in the add/add variant (a step this change does
  not touch); the rerun was **exit 0 / PASS**.
- Not covered: the dead-code finding link natively (the dead-code native fixture runs only in
  the full suite) and line ranges (only the start line is marked).

## Binary MCP content preview and save (2026-10-29)

- Commit `09ac96ac9`. Binary MCP resource blocks (`blob`) and prompt content (`data`) are no
  longer only described: their base64 is decoded strictly (malformed data is reported), PNG,
  JPEG, GIF and WebP are previewed from their own bytes (SVG and other types are not rendered),
  and every binary block offers "Save <name>" with a name from the resource URI's last segment,
  sanitized and given an extension from the media type. Text copies and draft insertion still
  omit binary blocks. The engine's existing 256 KiB insertion limit applies unchanged; the
  Tauri CSP already allows `data:` images.
- Checks: desktop **517 tests / 116 files PASS** (new `mcp-binary` tests: strict decoding,
  previewable types including SVG refusal, file names); typecheck **288 PASS**; Biome PASS.
- Native `--mcp` on portable identity `e0b4e42c4424-eb7323dfffaf`: **exit 0 / PASS** after one
  test correction. The loopback MCP fixture now serves a real 1×1 PNG resource; the preview
  decodes (natural width 1) and the saved `logo.png` has exactly the served bytes. The first
  run failed the existing "one page" assertion because WebView2 lists its own downloads flyout
  (`edge://downloads-hub/`) as a target after any download; the assertion now ignores only
  that built-in target and still requires the app page to be the only other one.
- Not covered: audio/PDF preview, content near the 256 KiB limit, and prompt image content
  natively.

## Find in the read-only source view (2026-10-29)

- Commit `eb11ac524`. Ctrl/Cmd+F in the read-only source view (the source region is now
  focusable) opens a find bar without replace: literal matching with optional match case,
  "N matches on M lines", every matching line marked, and Enter / Shift+Enter or the arrows
  stepping to the next or previous matching line, scrolled into view. Escape closes it and
  clears the marks; switching files closes it. Editing mode keeps the existing find and
  replace bar.
- Checks: desktop **518 tests / 116 files PASS** (new `matchLines` test); typecheck **289 PASS**;
  Biome PASS.
- Native `--files` on portable identity `97116e0e114a-eb7323dfffaf`: **exit 0 / PASS** on the
  first run. In `packages/alpha/src/index.ts`, "shared" reads "2 matches on 2 lines" with both
  lines marked; Enter, Next and Shift+Enter move the current line 1 → 2 → 1; Escape removes the
  marks.
- Not covered: very large files and matches spanning lines (marked at their first line).

## Recently ended session processes (2026-10-29)

- Commit `ada44b7d5`. The engine drops a process from `process.list` once it ends and reports no
  exit status. The Processes view now keeps the runs this window saw disappear under
  "Recently ended": PID, tool, command, start time, last time seen, the refresh by which it was
  gone and the minimum tracked duration, with an explicit note that how it ended is unknown.
  A reused PID with a new start time counts as a new run. The list holds up to 50 runs per
  session for the life of the window and can be cleared.
- Checks: desktop **522 tests / 117 files PASS** (new `session-process-ended` tests: diffing,
  newest first, PID reuse, bound, durations); typecheck **289 PASS**; Biome PASS.
- Native `--processes` on portable identity `49950b58ea75-eb7323dfffaf`: **exit 0 / PASS**. After
  the real batch termination the run appears as "Recently ended · 1" with its PID and the
  unknown-exit note.
- Not covered: exit codes (needs an engine contract) and history across app restarts.

## Editor indentation keys (2026-10-29)

- Commit `6e7ac447a`. In the file editor, Enter keeps the current line's leading whitespace and
  adds one unit after `{`, `[` or `(`; between a bracket pair the closing bracket moves to its
  own line. Tab inserts one unit or, over a multi-line selection, indents every touched line;
  Shift+Tab removes at most one unit from every touched line. The unit is a tab when most
  indented lines start with one, otherwise two spaces. Modified Enter and IME composition are
  left to the textarea.
- Fix found by the native proof: the caret after a key edit was set in an animation frame and
  lost when the controlled textarea re-rendered, so the next keystroke landed at the end of the
  file (this also affected the earlier Tab insertion). It is now applied in a layout effect
  once the textarea holds the new text.
- Checks: desktop **527 tests / 118 files PASS** (new `editor-indent` tests: unit detection,
  Enter with brackets and pairs, indent/outdent selections, key mapping); typecheck **290
  PASS**; Biome PASS.
- Native `--files` on portable identity `331d055607e8-eb7323dfffaf`: **exit 0 / PASS** with real
  keystrokes (Enter between braces, typing, Enter, Ctrl+A, Shift+Tab, Tab). The first build
  failed this step with the misplaced caret described above; the rebuilt app passes.
- Follow-up `7ee71aa7a`: the first version replaced the whole value, which kept these edits out of
  the textarea's undo history (Ctrl+Z after Enter no longer undid the newline). Each key edit
  is now applied as one `insertText` over the changed range (falling back to a value update if
  the command is refused), so Ctrl+Z undoes it like typing. Native `--files` on portable
  identity `d90a7b840ab1-eb7323dfffaf`: **exit 0 / PASS**, including Ctrl+Z restoring the text
  before Shift+Tab; desktop **528 tests PASS** (new `replacementRange` test).
- Not covered: language-specific rules beyond brackets.

## Selective file draft merge (2026-10-29)

- Commit `db6f7f816`. When another window changes a file's stored draft, the comparison dialog now
  also offers "Merge change by change": every change between your editor and the stored draft
  is shown side by side with a choice of Mine, Stored or Both (mine first), defaulting to
  Mine, and the merged draft is previewed. "Keep merged draft" stores it against the revision
  shown (a newer peer change reopens the comparison instead of being overwritten) and puts it
  in the editor. "Keep my draft" and "Use stored draft" are unchanged; project files are not
  written.
- Checks: desktop **531 tests / 119 files PASS** (new `draft-merge` tests: segments, exact
  reconstruction of either side, mixed and both choices, empty and identical drafts);
  typecheck **292 PASS**; Biome PASS.
- Native `--files` on portable identity `1a35b53cc1d7-eb7323dfffaf`: **exit 0 / PASS** on the
  first run. After the existing "Use stored draft" round, a second peer draft write is merged
  with "Both, mine first"; the preview, the editor and the natively stored draft all hold the
  merged text.
- Not covered: three-way merging against the saved file and very large drafts (the line diff
  falls back to one delete/add block past its budget).

## Dialogs return focus to their opener (2026-10-29)

- Commit `3b6b269f5`. Every desktop dialog uses the shared `Modal`. It closed its native
  `<dialog>` in a passive effect, which React runs after removing the element, so focus fell to
  the document body when a dialog closed (Escape, Cancel or completion). Opening and closing
  now run in a layout effect: the element focused before `showModal` is remembered and focused
  again before the dialog leaves the document, if it is still connected.
- Proof: a new native step in the bulk-move scenario (open "Move selected…", Escape) failed on
  the previous build with focus on the body, and passes on portable identity
  `2d050b469031-eb7323dfffaf`. The same build passed native `--files`, `--composer` and
  `--chimera` (dialog-heavy scopes). The `--files` run first exposed a test race added with
  the indentation steps (the draft already existed, so the reload could precede the latest
  draft write); the test now waits for the stored draft text itself.
- Checks: desktop **531 tests / 119 files PASS**; typecheck **292 PASS**; Biome PASS.
- Not covered: every individual dialog natively, and dialogs whose opener is removed while
  they are open (focus then stays where the browser puts it).

## Native acceptance deferred until Desktop v2 is complete (2026-10-29)

From this point the user asked that native (Tauri + Playwright) runs wait until the whole
Desktop v2 implementation is finished, because each run takes over the screen and mouse. The
increments below were verified with the desktop unit suite, typecheck and Biome only. Their
native scenario steps are written and committed, but **have not been run**; they will run in
one final native pass.

## Review reply editing and deletion (2026-10-29)

- Commit `93776af2c`. Each reply on a Git review note can be edited in place or deleted; an
  empty edit is refused, and deleting the last reply leaves no empty reply list behind. Saves
  keep the existing project revision check.
- Checks: desktop unit suite PASS (new reply edit/delete tests); typecheck and Biome PASS.
- Native step written (`native-files.mjs`: add, edit and delete a second reply); **not run**.

## Chronicle lineage export (2026-10-29)

- Commit `5af3af5c4`. A traced evidence lineage offers "Export lineage JSON" (the engine graph
  exactly as returned) and "Export lineage Markdown" (events table plus relationships with
  their kind and the engine's confidence classification unchanged; the export states the seed,
  counts and whether the engine truncated the graph).
- Checks: desktop unit suite PASS (new lineage export tests); typecheck and Biome PASS.
- Native step written (`native-chronicle-export.mjs`: trace, export both, parse the JSON);
  **not run**.

## Dead-code finding ranges (2026-10-29)

- Commit `1a21ceeca`. Opening a dead-code finding passes its end line too: the read-only view
  marks every line from start to end, and the editor selects the whole range. Single-line
  targets behave as before.
- Checks: desktop unit suite, typecheck and Biome PASS. No native step (the dead-code fixture
  runs only in the full suite).

## Bulk copy of text files (2026-10-29)

- Commit `04c96b73c`. "Copy selected…" copies picked files into a destination folder. The
  engine has no copy command, so each copy reads the saved source, creates the target
  (`files.create` refuses an existing path, so nothing is overwritten) and writes the text with
  `expectedSha256` of empty content, i.e. only into the file it just created. Folders are
  refused up front; binary and over-limit files are refused per item; unsaved editor text is
  not copied (edited files must be saved first).
- Checks: desktop unit suite PASS (copy target and empty-content hash tests); typecheck and
  Biome PASS.
- Native step written (`native-file-bulk.mjs`: one copied file, one refused existing target,
  bytes checked); **not run**.

## Recent models quick switch (2026-10-29)

- Commit `9e2ec1ac3`. Every model picker shows up to five recently chosen models above the
  search, kept on this desktop. A recent is offered only while its provider is still offered
  and the current profile policy allows the model; choosing it goes through the same
  policy-checked switch and may change the provider.
- Checks: desktop **538 tests / 120 files PASS** (new `model-recents` tests); typecheck and
  Biome PASS.
- Native step written (`native-profile-model-policy.mjs`: switch back to the alternate from the
  recents row); **not run**.

## Dialog backdrop click closes like Escape (2026-10-29)

- Commit `a6e00e988`. A press that both starts and ends outside a dialog's box closes it through
  the same path as Escape (focus returns to the opener). A drag that starts inside the dialog
  and ends on the backdrop, such as a text selection, does not close it.
- Checks: desktop unit suite, typecheck and Biome PASS.
- Native step written (`native-file-bulk.mjs`: backdrop click closes the bulk dialog);
  **not run**.

## Folder copy (2026-10-29)

- Commit `82f8236cf`. Picked folders can be copied with their text files (at most 200 files and
  8 MiB per copy). Every source file is read and validated before anything is created; a
  binary or over-limit file refuses the whole copy up front. Each target is created and then
  written with the empty-content `expectedSha256`, so existing files are never overwritten. If a
  later item fails, the error names how many files were already copied.
- Checks: desktop unit suite PASS (new folder copy plan tests); typecheck and Biome PASS.
- Native step written (`native-file-bulk.mjs`: nested folder copied, bytes checked); **not run**.

## Automation run comparison (2026-10-29)

- Commit `1355a4347`. Two recent runs of a job can be picked and compared side by side from
  their recorded results only: status, trigger, duration, agent and verification status,
  token usage, iterations, catalog cost estimate, exit code, error and changed files (only in
  one run / in both). Facts a run did not record show "Not recorded", not zero; a truncated
  changed-file list marks the overlap as partial.
- Checks: desktop unit suite PASS (new run comparison tests); typecheck and Biome PASS.
- No native step yet (the automation fixture does not produce two finished runs).

## Kanban same-field conflicts (2026-10-29)

- Commit `28eb3afa0`. Before saving an inspector edit, the task is re-read. Fields that this
  edit changes and that another window also changed to a different value are listed with both
  values; the user keeps the other window's values or saves their own for those fields. Fields only the
  other window changed are not in the patch and are kept. A task removed elsewhere is not
  recreated. The engine has no task revision, so this is a read-compare preflight, not an
  atomic check.
- Checks: desktop unit suite PASS (new `sameFieldConflicts` tests); typecheck and Biome PASS.
- No native step yet.

## High contrast appearance (2026-10-29)

- Commit `a29f157b0`. Appearance settings add Contrast: System (follows `prefers-contrast:
  more`), Standard and High. High raises muted text and borders toward the foreground and
  always draws focus outlines. The choice is applied before first paint from the cached
  appearance.
- Checks: desktop unit suite PASS (updated appearance tests); typecheck and Biome PASS.
- Native step written (`native-appearance.mjs`: switch to High and back, `data-contrast`
  checked); **not run**.

## File context menu keyboard ownership (2026-10-29)

- Commit `0c5626652`. The file context menu is a `menu` with `menuitem`s. The first item takes
  focus when it opens; arrow keys, Home and End move between items; Escape or Tab closes it and
  focus returns to whatever opened it. An outside click still closes it.
- Checks: desktop unit suite, typecheck and Biome PASS.
- Native step written (`native-files.mjs`: first item focused, ArrowDown/End, Escape returns
  focus to "File actions"); **not run**.

## Composer options popover dismissal (2026-10-29)

- Commit `439f37ce4`. The composer options popover closes on Escape (focus returns to its
  summary) and on a press outside it. Inline disclosures elsewhere are unchanged: only this
  `<details>` floats over other content.
- Checks: typecheck and Biome PASS; desktop unit suite PASS.
- Native step written (`native-attachments.mjs`); **not run**.

## MCP audio content plays in place (2026-10-29)

- Commit `72d7d52c4`. Binary MCP content with an MP3, WAV, Ogg or WebM audio type gets an audio
  player built from its own bytes, next to the existing save action. The window CSP adds
  `media-src 'self' data:` for this; frames and objects stay disallowed, so PDF content remains
  save-only.
- Checks: desktop unit suite PASS (updated `mcp-binary` tests); typecheck and Biome PASS.
- Native step written (`native-mcp-content.mjs`: a real 10 ms WAV resource loads its metadata);
  **not run**.

## Cross-provider model comparison (2026-10-29)

- Commit `09027a10e`. Comparison picks survive a provider change, so models of different
  providers can be compared in one table; each column names its provider, and "Use" switches the
  provider too when needed. Picks whose provider is no longer offered, or whose model the
  profile no longer allows, drop out of the table.
- Checks: typecheck, Biome and desktop unit suite PASS.
- Native step updated (`native-profile-model-policy.mjs`: status text); the fixture has one
  provider, so a two-provider native case is still missing. **Not run**.

## Line comment toggle in the code editor (2026-10-29)

- Commit `8b0b2ea87`. Ctrl+/ (Cmd+/) comments or uncomments the touched lines with the
  language's line marker (`//`, `#` or `--`, from the file name); languages without line
  comments (CSS, HTML, JSON, Markdown) are left alone. The edit goes through `insertText`, so it
  is undoable like typing.
- Checks: desktop unit suite PASS (new `editor-comment` tests); typecheck and Biome PASS.
- Native step written (`native-files.mjs`: comment and uncomment a selection); **not run**.

## Inferred Atlas communities (2026-10-29)

- Commit `4ece905eb`. The subsystem view can group nodes into communities computed from the
  stored references alone (deterministic weighted label propagation). They are named
  "Inferred: <shared folder>" or "Inferred: around <top-ranked member>", and nodes without
  references are "Unconnected". When the index stored no subsystem or package, inferred
  grouping is the default; otherwise it is opt-in. No edge is added or changed.
- Checks: desktop unit suite PASS (new `atlas-communities` tests, including order
  independence); typecheck and Biome PASS.
- Native step written (`native-atlas.mjs`: switch to inferred and back); **not run**.

## Chronicle prompt manifest inspection (2026-10-29)

- Commit `bc6d4ad25`. A Chronicle event that recorded a prompt manifest shows it as sections:
  message, token-estimate and byte totals, role and block counts, system prompt composition by
  layer (or a note when the manifest predates per-block composition), tool counts and names (or
  the reference to the earlier request that stored them), and the itemised recent messages with
  the count Chronicle left out. Values the manifest did not record show "not recorded".
- Checks: desktop unit suite PASS (new `chronicle-manifest` tests); typecheck and Biome PASS.
- Native fixture and step written (`native-chronicle-fixture.mjs`, `native-evidence.mjs`);
  **not run**.

## Theme-aware status and lane colors (2026-10-29)

- Commit `6c55cc625`. Git status, the file menu's delete action and the Git history lanes no
  longer use fixed colors that ignore the theme: deleted/unmerged use the danger token, and
  untracked files and lanes 1–5 use light/dark pairs. The terminal surface stays dark on
  purpose.
- Checks: Biome PASS. Visual confirmation belongs to the final native pass.

## Selective merge for mailbox and roster drafts (2026-10-29)

- Commits `077e7417f` and `2b7964fc8`. When another window saved a different unsent mailbox
  message or roster document draft, the conflict notice now also offers the change-by-change
  merge used for file drafts. Mailbox merging combines the bodies and keeps this window's
  recipients, subject and other fields; roster merging is offered only when both drafts start
  from the same stored text. The merged result becomes the saved draft through the existing
  revision check.
- Checks: desktop unit suite PASS (new mailbox merge test against the compare-and-set slot);
  typecheck and Biome PASS.
- No native step yet.

## Kanban resource boundaries (2026-10-29)

- Commits `79b724c68` (task) and `38de169f0` (board). A task's inspector has a Boundary section, and the board
  header opens the board boundary. Both edit enforcement (ask or block), shell/opaque tool
  access and allow/deny selectors (kind, project-relative path, access, note). Empty,
  absolute and escaping paths are flagged before sending; the engine still validates and
  normalizes every selector, and the editor then shows what it stored. Saving re-reads the
  stored boundary and refuses to overwrite one another window changed. Removing a task
  boundary leaves only the board boundary; the task view states that both are evaluated.
- Checks: desktop unit suite PASS (new `kanban-boundary-model` tests); typecheck and Biome PASS.
- Native steps written (`native-kanban-execution.mjs`: task and board boundaries saved,
  normalized and removed before dispatch); **not run**.

## Window placement is remembered (2026-10-29)

- Commit `3c312b0a1`. The main window and each project window reopen at their last logical
  position and size, maximized if they were. Placements are recorded on move/resize (not
  while minimized; a maximized window keeps its last normal bounds) and written atomically to
  `window-geometry.json` in the desktop data directory when a window closes; at most 64 are
  kept, newest first. A placement whose title area would be off every connected monitor (a
  disconnected display) is ignored and the window opens at its default place; sizes below the
  800 × 600 minimum are raised. Preview windows are not remembered.
- Checks: Rust tests PASS (`cargo test --no-default-features`, 25 tests including 4 new
  `window_geometry` tests); `cargo check` and `rustfmt --check` PASS.
- No native step: moving real windows belongs to the final native pass.

## Private preview windows with opt-in developer tools (2026-10-29)

- Commit `d8cff3cc5`. Local previews open in a private (incognito) webview profile, so cookies and
  storage are neither shared with other previews nor kept after the window closes. Developer
  tools no longer open with every preview; the preview dialog has an "Open developer tools"
  option. The localhost-only URL check and the absence of desktop IPC are unchanged.
- Checks: `cargo check`, `rustfmt --check`, typecheck and Biome PASS.
- No native step exists for previews yet; the final native pass must open one with and
  without developer tools and check that storage does not survive a reopen.

## Off-screen chat messages skip rendering work (2026-10-29)

- Commit `8c7c9d301`. Live chat messages use `content-visibility: auto` with a remembered intrinsic
  size, so the browser skips layout and paint for messages outside the viewport while they stay
  in the DOM (find-in-page, copy and accessibility are unchanged). This is not list
  virtualization: React still renders every message, and the session history view is
  unchanged to keep exact-ID navigation stable.
- Checks: Biome PASS. The startup/scroll measurement on a long transcript belongs to the final
  native pass.

## Preview URLs from process output (2026-10-29)

- Commit `98ac0cb93`. When a session process's output is shown, local URLs it printed (localhost,
  127.0.0.1, [::1]; `0.0.0.0` is offered as localhost) appear as "Preview <url>" buttons, newest
  first and at most five, after colour codes and trailing punctuation are stripped. Each opens
  the private preview window; remote hosts are never offered.
- Checks: desktop unit suite PASS (new `process-preview-urls` tests); typecheck and Biome PASS.
- Native fixture and step written (`local-provider.mjs` prints a URL; `native-processes.mjs`
  checks the button without opening it); **not run**.

## Stop waiting for a refinement (2026-10-29)

- Commit `18c952fe5`. While a refinement runs, "Stop waiting" ends the wait in this dialog: the
  draft and any earlier refinement stay reviewable, a late reply is ignored, and "Try again"
  starts a new request. The engine has no refinement cancel endpoint, so the message says the
  engine may still finish the abandoned request; no cancel is claimed.
- Checks: typecheck and Biome PASS; desktop unit suite PASS.
- No native step: the fixture refiner answers too quickly to stop; a slow-refiner fixture is
  needed for the final pass.

## Several references to one file (2026-10-29)

- Commit `bc793fc15`. A file can be referenced whole and by several line ranges or quotes at once;
  each distinct reference is its own chip and wire line, and an identical one is not added
  twice. Editing a chip's range changes only that chip. This replaces the earlier "one reference
  per file" rule; older messages still parse, and the message's file list stays unique.
- Checks: desktop unit suite PASS (566 tests; new multi-reference test); typecheck and Biome
  PASS.
- Native steps updated (`native-composer-resources.mjs`: whole file, range and quote of
  README.md sent together); **not run**.

## Engine work under the approved --no-verify (2026-10-29)

The user approved committing engine changes with `--no-verify` while another session's
`packages/*` edits keep the Core API snapshot hook refusing. Only this session's files are
staged; the other session's edits stay untouched.

### Renamed and copied changes show their origin

- Commit `91f74aa22`. `git.changes` now keeps the original path git reports after a rename or
  copy (`origPath`) instead of discarding it. The Files change list shows "Renamed from …" or
  "Copied from …" under such a file (the path is repository-relative, as git reports it).
- Checks: RED then GREEN in `packages/webui-server/tests/git-handlers.test.ts` (staged
  `git mv`); 57 git handler/route tests and the webui-server typecheck PASS; desktop typecheck
  and Biome PASS.
- No native step yet.

### Retained images in session history

- Commit `97b5688c4`. Transcript pages still never carry image bytes. `session.inspect` accepts
  `transcriptImage: { messageIndex, blockIndex, expectedRevision }` and returns one image
  stored in the session as a data URL, only for PNG, JPEG, GIF or WebP, at most about 4 MiB,
  with valid base64 and an unchanged transcript revision. URL-sourced images are not fetched
  and markup formats such as SVG are refused. The history view shows "Show image" on each image
  attachment and renders it only after that read.
- Checks: RED then GREEN in `packages/webui-server/tests/session-transcript.test.ts`; 13
  related tests and the webui-server typecheck PASS; desktop suite **566 PASS**, typecheck and
  Biome PASS.
- Native step written (`native-project-history.mjs`: the fixture's placeholder bytes are
  refused and never rendered); **not run**.

### Process exits from the engine's record

- Commit `bcc3caa16`. The tools process registry now remembers the last 50 processes that left it
  (unregistered on exit/close or pruned as exited orphans) with the exit code and signal their
  child reported, whether a kill was requested, and when they ended. `process.list` adds them
  as `ended` (session-scoped when the request names a session); older tool builds send the
  list without it. The desktop shows "Exit code N", "Terminated on request · SIGNAL" or "Exit
  not reported" from that record and only falls back to the window-observed list when the
  engine does not send one. An unreported exit is never shown as success.
- Checks: RED then GREEN for the registry (`packages/tools/tests/process-registry.test.ts`, 37
  tests) and the handler (`process-handlers.test.ts`); tools and webui-server typechecks PASS
  (tools `dist` rebuilt for the declarations); desktop suite **568 PASS**, typecheck and Biome
  PASS.
- Native step updated (`native-processes.mjs`: the terminated fixture reads "Terminated on
  request"); **not run**. The final native pass needs the bundled engine rebuilt from this
  tree.

### Older session side effects

- Commit `a44ff8600`. `side_effects.list` accepts optional `before` (exclusive position) and
  `limit` (1–200) and reports `start`; without them it still sends the newest 50 with the same
  `truncated` meaning. The audit view shows which records are loaded and offers "Load older
  records". Each older page is requested with one record of overlap and is refused unless it
  ends with the oldest loaded record, because the runtime keeps at most 500 and drops the
  oldest. Live refresh pauses while older records are shown, with "Return to latest".
- Checks: RED then GREEN in `introspection-routes.test.ts` (17 related tests) and the
  webui-server typecheck; desktop suite PASS with the new join test; typecheck and Biome PASS.
- No native step: the fixture session records fewer than 50 side effects.

### Older mailbox messages

- Commit `de445710a`. `MailboxQuery` gains `until`, an inclusive timestamp upper bound normalized to
  an instant like `since`; the SQLite store, the daemon IPC query codec and
  `mailbox.messages` pass it through (invalid values are ignored). The desktop mailbox offers
  "Load older messages" when the loaded list fills the chosen window: it reads from the oldest
  loaded timestamp with the same view filters and actor scope, skips messages already loaded,
  and stops with "No older messages in this view" on a short page. If more messages than one
  page share the oldest timestamp, it says the bound cannot move past them instead of looping.
  Reloading returns to the recent window.
- Checks: store test (`sqlite-mailbox-store.test.ts`, 51 tests) and the handler test reaching
  all 250 seeded messages past the 200 clamp (it failed until the coordination `dist` carried
  the change); 632 coordination mailbox tests, contracts, coordination and webui-server
  typechecks PASS; desktop suite **570 PASS**, typecheck and Biome PASS. The store test was
  written before the change but its RED was not run separately.
- No native step yet. The project daemon and bundled engine must be rebuilt from this tree
  before the final native pass.

### Atomic Kanban task edits

- Commit `d4c28d0a9`. `updateTask` accepts `expectedUpdatedAt` and checks it inside the board
  write, refusing with `KANBAN_TASK_CONFLICT` when the task changed since that version was
  read; `kanban.task.update` passes it through. The task inspector sends the version from its
  pre-save read, so the same-field review (`28eb3afa0`) is now backed by an atomic check: a
  save racing another window's save is refused and the inspector stays open with its draft.
  Callers that do not send a version behave as before.
- Checks: RED then GREEN in `packages/kanban/tests/manager-async.test.ts`; kanban suite **1332
  PASS**, 82 webui-server Kanban tests PASS, kanban and webui-server typechecks PASS (kanban
  `dist` rebuilt); desktop suite **570 PASS**, typecheck and Biome PASS.
- No native step yet; the Kanban project server must be rebuilt for the final native pass.

### Long history messages beyond 100 blocks

- Commit `72a0c0af7`. `session.inspect` accepts `transcriptBlocks: { messageIndex, expectedRevision,
  blockOffset }` and returns the next 100 blocks of that message, projected like a transcript
  page (bounded text and tool inputs, no media bytes) with `nextBlockOffset`. History
  messages that had "N additional blocks are outside this bounded view" now offer "Load next …
  blocks" until the message is complete; a changed transcript is refused.
- Checks: RED then GREEN in `session-transcript.test.ts` (230-block message); webui-server
  typecheck PASS; desktop suite PASS, typecheck and Biome PASS.
- No native step yet (the history fixture has no message over 100 blocks).

### Complete tool inputs in history

- Commit `d9d8cc400`. `session.inspect` accepts `transcriptToolInput: { messageIndex, blockIndex,
  expectedRevision }` and returns that recorded tool request's complete input (refused above
  1,000,000 serialized characters or when the transcript changed). History tool requests keep
  their bounded preview and offer "Show complete input".
- Checks: RED then GREEN in `session-transcript.test.ts`; webui-server typecheck PASS; desktop
  suite PASS, typecheck and Biome PASS.
- No native step yet.

### Roster knowledge checklist editing

- Commit `478159aef`. New `agent-roster.read-knowledge` and `agent-roster.update-knowledge` read and
  write a role's knowledge manifest (`.wrongstack/agents/<role>/knowledge.json`): the checklist
  (at most 50 trimmed items of 500 characters, blanks dropped) and the re-verify threshold
  (0–1), keeping the manifest's live queries. A save carrying `expectedChecklist` is refused
  when the stored checklist changed since it was read. The roster's Learning section shows an
  editor with revert and save.
- Checks: RED then GREEN in `agent-roster-handlers.test.ts` (26 tests); webui-server
  typecheck PASS; desktop suite PASS, typecheck and Biome PASS.
- Native step written (`native-agent-roster.mjs`: saved checklist read back from
  `knowledge.json`); **not run**.

### Project usage from the session catalog

- Commit `4e79ad234`. `sessions.list` with `usageSummary: true` reads up to the newest 5,000
  conversations from the session catalog and totals their recorded `tokenTotal` per provider
  and model, counting sessions without a finite total separately and saying when the scan bound
  was reached. No price or cost is derived. Session history offers "Project usage" with a
  "Summarize recorded usage" action and a table by model.
- Checks: RED then GREEN in the new `session-usage-summary.test.ts`; webui-server typecheck
  PASS; desktop suite **571 PASS**, typecheck and Biome PASS.
- Native step written (`native-project-history.mjs`); **not run**.

### Line-level Git staging

- Commit `a32b75626`. `git.hunk.apply` accepts `lines` (indices of change lines in the reviewed
  hunk). The server still builds the patch from the reviewed hunk: applied forward, unselected
  additions are dropped and unselected removals become context; when unstaging, the roles swap.
  Within each run of changes the applied side keeps its order, header counts are recomputed and
  `git apply --recount` is used. Context lines, out-of-range or empty selections, and hunks
  with an end-of-file newline marker are refused. The hunk review shows a checkbox on every
  change line and "Stage/Unstage N selected lines".
- Checks: RED then GREEN in `git-hunks.test.ts` (real repository: stage b→B only, then unstage
  B only; partial-hunk ordering cases); 19 git hunk/route tests and the webui-server typecheck
  PASS; desktop suite PASS, typecheck and Biome PASS.
- Native step written (`native-files.mjs`: only the removal of "line 3" enters the index, then
  undone); **not run**.

### Skill edits checked against the read text

- Commit `68b209ea9`. `skills.edit` accepts `expectedBody` and refuses the write when the skill
  file no longer has that text, checked immediately before the atomic write. The skill library
  sends the text it opened, so an edit racing another window's save is refused with its draft
  kept. Without `expectedBody` the edit behaves as before. This narrows, but does not remove,
  the window between the check and the write.
- Checks: RED then GREEN in the new `skills-edit-expected.test.ts`; 162 skills and payload
  validation tests and the webui-server typecheck PASS; desktop suite PASS, typecheck and Biome
  PASS.
- No native step yet.

### Create-only prompt templates

- Commit `f9aaad217`. `prompts.create` accepts `ifAbsent: true`: right before saving it re-reads the
  library past the loader cache and refuses when a user or project prompt with the same
  identifier exists (a built-in one is only shadowed). The desktop template form sends it in
  addition to its existing preflight, so a prompt saved meanwhile by another window is not
  replaced. As with skills, this narrows the race window rather than locking the store.
- Checks: RED then GREEN in `prompts-handlers.test.ts` (19 tests); webui-server typecheck PASS;
  desktop suite PASS, typecheck and Biome PASS.
- No native step yet.

### Deleting automation jobs

- Commit `6c37c83a7`. The automation store gains `remove(id, expectedRevision)` and the management API
  `DELETE /v1/jobs/:id?expectedRevision=N` (proxied as `/api/automation/jobs/:id`). A stale
  revision or a queued/running run of the job answers 409, an unknown job 404, a missing
  revision 400. Because every stored run must belong to a stored job, the job's run records are
  removed with it; artifact files on disk are not touched, and the reply reports how many run
  records went. The desktop asks for confirmation with that explanation before deleting.
- Checks: RED then GREEN in `automation-management.test.ts` (25 tests; 100 automation tests
  overall) and the runtime typecheck; desktop suite PASS, typecheck and Biome PASS.
- Native step written (`native-automation-management.mjs`: confirm and delete the fixture job
  at the end); **not run**.

### Side effects read from the session journal

- Commit `292458269`. Every side-effect record is also appended to the session journal, so
  `session.inspect` accepts `journalSideEffects: { before?, limit? }` and pages those
  `side_effect` events with the `side_effects.list` shape (`limit` 1–200, default 100). The
  audit view gains a "Side-effect source" choice: the live runtime window (polled, at most 500
  records, empty after a host restart) or the session journal (read on request, including records
  the runtime has dropped). Older journal pages use the same one-record overlap check.
- Checks: RED then GREEN in `session-recovery-desktop.test.ts` (real session store and route);
  webui-server typecheck PASS; desktop suite **572 PASS**, typecheck and Biome PASS.
- Native step written (`native-side-effects.mjs`: the approved command's record read from the
  journal); **not run**.

### Steering ahead of a nonempty queue

- Commit `f491f6d2f`. `queue.add` accepts `front: true` and places the prompt ahead of the queued
  ones; engines advertise it as the `session.prompt-queue-front` protocol capability. "Stop &
  steer" while prompts are queued now sends the instruction to the engine queue first, then
  stops the run, so the queue starts the instruction when the turn ends and the waiting prompts
  keep their order behind it. If stopping fails, the instruction stays first and runs when the
  turn ends, and the composer says so. Engines without the capability keep the earlier refusal
  ("Remove pending queued prompts…"). A second steer from another window placed in the meantime
  goes ahead of the first; nothing else can.
- Checks: RED then GREEN in `session-prompt-queue.test.ts` (26 tests, through the queue message
  handler); webui-protocol suite (261) and build, webui-server typecheck PASS; desktop suite
  **573 PASS**, typecheck and Biome PASS.
- Native step rewritten (`native-composer.mjs`: the steering prompt reaches the provider before
  the already-queued one); **not run**.

### Dead-code apply bound to the reviewed preview

- Commit `12e1dcf59`. A dead-code plan carries `revision`, a SHA-256 over every planned file's
  action and exact before/after contents. `/api/deadcode/apply` accepts `expectedRevision`;
  the engine re-scans as before and, when the new plan's revision differs, writes nothing and
  returns `stale: true` with the new plan (a non-string value is a 400). The comparison and the
  write happen in the same step, with no await between them. Only the first write is bound:
  later attempts are that plan minus findings excluded for failing verification, reported in
  `excluded` as before. The desktop sends the revision of the preview it showed and, on a stale
  reply, shows the new preview and says nothing was written; its earlier diff comparison stays
  for engines without revisions.
- Checks: RED then GREEN in `dead-code-engine.test.ts` (file edited after review: refused,
  file untouched, new revision applies); 49 dead-code tests and the tools typecheck PASS (tools
  `dist` rebuilt); `deadcode-handlers.test.ts` passes the revision through the HTTP route;
  webui-server typecheck PASS; desktop suite **574 PASS**, typecheck and Biome PASS.
- The existing native dead-code step now applies with the revision; **not run**.

### Conditional mission writes

- Commit `1cbf250f5`. `goal-state.set`, `.pause`, `.resume` and `.clear` accept `expectedMission`:
  the mission id the window reviewed (its `setAt` for older missions, an empty string for "no
  mission"). It is compared inside the locked `goal.json` update; a different mission leaves the
  file untouched and answers `goal-state.error` ("The mission changed since it was read…"), and
  a refused set does not start refinement. Requests without the field behave as before. The
  desktop mission panel sends the mission it shows with every write, so a second window that
  also saw no mission cannot replace one created meanwhile.
- Checks: RED then GREEN in the new `goal-mission-conditional.test.ts` (real `goal.json` under a
  temporary `WRONGSTACK_HOME`); the existing 10 goal handler tests and the webui-server typecheck
  PASS; desktop suite **574 PASS**, typecheck and Biome PASS.
- No new native step.

### Session model plans saved over the plan that was read

- Commit `0820f4c99`. `prefs.update` accepts `expectedSubagentModelPlan` beside
  `subagentModelPlan`. It is not a preference: it is removed before validation and never
  persisted. Both plans are normalized (roles in name order) and compared against the plan on
  the calling session immediately before the plan setter, which records the new plan before its
  first await, so of two windows saving over the same read plan only the first applies; the
  other gets "The session model plan changed since it was read". Engines advertise this as
  `session.subagent-plan-expected`; the desktop sends the plan it just read only to such engines
  (older ones would reject the unknown key) and keeps its read-compare-write check for the rest.
- Checks: RED then GREEN in `prefs-subagent-model-plan.test.ts` (8 tests; 27 with the related
  prefs suites); webui-protocol suite (261) and build, webui-server typecheck PASS; desktop
  suite **574 PASS**, typecheck and Biome PASS.
- No new native step.

### Design override writes checked under a file lock

- Commit `ab6991bf3`. `recordOverrides` and `recordKitChoice` now read and write
  `.design/active.json` under its file lock, so a kit choice or override write from another
  runtime (CLI tool, WebUI, desktop) cannot land between an override write's read and write;
  two concurrent merges both survive. `recordOverrides` takes an optional expectation (the kit
  and, per key, the value the caller saw, '' for none) checked inside the lock and throws
  `DesignOverridesChanged` on a difference. `design.set` and `design.tune` accept `expected` and
  answer `{ ok: false, conflict: true }` on a refusal. The desktop sends the kit and the values
  it has just read for the keys it writes (tuning sends the kit only, because the engine resolves
  tuning keys), and reports a refusal with the draft kept.
- Checks: RED then GREEN in `design-project-store.test.ts` (stale value, other kit, concurrent
  merges); new route test `design-checked-overrides.test.ts`; 24 webui-server design tests and
  the core and webui-server typechecks PASS (core `dist` rebuilt); desktop suite **575 PASS**,
  typecheck and Biome PASS.
- Pre-existing and unrelated: `design-detect.test.ts` "injects a stable dealt three…" fails in
  this tree before and after the change.
- Not committed: the Core API snapshot regeneration. In this shared tree it also picks up another
  session's uncommitted CLI imports, so it must be regenerated once that work lands.
- Kit pinning and swapping became conditional in the next entry.

### Conditional design kit pinning and swapping

- Commit `7924516d6`. `recordKitChoiceIfCurrent` pins a kit only when `active.json` still names the
  expected kit (null = none), reading, deciding the kept overrides and writing under the same
  lock. `design.use` and `design.swap` accept `expectedKit` and answer `{ ok: false, conflict:
  true }` without touching the session's design state when another kit was pinned meanwhile;
  without it they behave as before. The desktop gallery sends the kit it shows.
- The expectation is compared with the persisted kit. The gallery shows the session's kit
  when one is set, and both are written together by every pin path, so they agree in practice.
- Checks: `design-checked-overrides.test.ts` extended (stale none/other kit refused and file
  unchanged, same-kit pin keeps overrides, swap clears them), 24 design route tests, core and
  webui-server typechecks PASS (core `dist` rebuilt); desktop suite **575 PASS**, typecheck and
  Biome PASS. This test was written after the change, so it has no separate RED run.

### Bulk file moves and deletions, all or nothing

- Commit `aa13aeae5`. New `files.move_many` (`items: [{ from, to }]`) and `files.delete_many`
  (`filePaths`, `recursive`), at most 500 items, advertised as `files.batch`. Every item is
  checked before anything changes: inside the project, not the root, source present, target
  absent in an existing folder, a non-empty folder only with `recursive`, no item inside another,
  no two targets alike, no move into itself or onto another selected item. Renames then run in
  order and, if one fails, the completed ones are renamed back in reverse; the reply names any
  item that could not be put back. Deletion first renames every item into one
  `.wrongstack-delete-…` folder in the project root and removes that folder only after all moved;
  if emptying it fails, the reply carries a warning naming it. Another process can still change
  the files during a batch; this is not a lock.
- The desktop bulk dialog uses one batch for move, rename and delete on such engines and says
  "No item was changed" on a refusal; copying and older engines keep the per-item path with its
  per-item report.
- Checks: RED then GREEN in the new `file-batch-mutations.test.ts` (real files through the
  content route: refused batches leave every file in place, overlaps/root/outside refused);
  75 related file tests, webui-protocol suite (261) and build, webui-server typecheck PASS;
  desktop suite **577 PASS**, typecheck and Biome PASS. Restoring after a failure partway through
  the renames is not exercised by a test, because no failure can be injected there without mocks.
- The existing native bulk steps now go through the batch path; **not run**.

### Redo the last rewind

- Commit `7722534e8`. New `session.redo` serves core `redoLastRewind` for the acting session,
  with the rewind's guards (refused during an active run, or when the session is not open in
  this runtime). It re-applies the rewind's recorded file changes only if every touched file still
  holds what the rewind left (otherwise nothing changes and the reply names the files), restores
  the cut journal, reloads the live conversation and broadcasts a replay. With no rewind to undo,
  or after a later prompt, it refuses. History & recovery gains "Redo last rewind" and shows the
  re-applied files.
- Checks: RED then GREEN in `session-recovery-desktop.test.ts` (nothing to redo; edit after the
  rewind refused and kept; active run refused; real redo restores the file and broadcasts);
  71 related session route tests, 46 routing/embedded tests, webui-protocol suite and the
  webui-server typecheck PASS; desktop suite **578 PASS**, typecheck and Biome PASS.
- Native step written (`native-session-recovery.mjs`: redo restores the file, then rewind
  again); **not run**.

### Code Assist: every written file reviewed and restorable

- Commit `da9276e20`. On editing runs the engine listens to the worker's `tool.started`, which the
  executor emits synchronously just before a tool runs, and reads the target of each `write` and
  `edit` call at that moment (first write per file; at most 50 files, 1 MiB each, 8 MiB in
  total, UTF-8 only). `code.assist.result` then carries `edits` (project-relative path and text
  before the run, null for a file the run created) and `uncaptured` (tools that can change files
  without one readable target — shell, replace, patch, formatters and others — plus paths outside
  the project or over the limits). The panel shows a comparison and restore for each captured
  file; a created file can be removed again only while it still holds the content shown. Older
  engines keep the single target-file snapshot.
- Each restore is checked against the content shown (version-bound write, or re-read before
  removal). There is no all-files restore: files are restored one by one.
- Checks: RED then GREEN in the new `code-assist-edit-capture.test.ts` (real files; a second write
  keeps the first before-content; created file, outside path and shell reported); 14 Code Assist
  route tests and the webui-server typecheck PASS; desktop suite **579 PASS**, typecheck and
  Biome PASS.
- No native step yet: a real editing run needs a live model.
- Follow-up `a777dd932` (security review finding): the target is resolved through `realpath` (the
  nearest existing folder for a file still to be created) and must lie inside the real project
  root; a target reached through a link leading outside is reported as uncaptured and never
  read. Covered by a junction case in the same test file (3 tests PASS).

### Line staging for added and deleted files

- Commit `5e3d9d93a`. Hunk review now covers a text file that a layer adds or deletes (one hunk,
  no mode or binary change); a working-tree deletion is reviewable although the file is gone,
  with the same project containment. Such hunks are line-selection only (`linesOnly`): the
  engine computes the resulting index content — staging an added file keeps the selected lines,
  staging a deletion keeps the unselected ones, unstaging the reverse — stores it with
  `git hash-object -w` and writes it with `git update-index --cacheinfo` in the file's mode. A
  selection that would add or remove the whole file is refused in favour of the whole-file
  controls, as is a file without a final newline. The panel hides "Stage hunk" for these.
- Untracked files had no unstaged diff in Git, so they appeared here only once staged (or marked
  intent-to-add). See "Line staging for untracked files" below.
- Checks: RED then GREEN in `git-hunks.test.ts` (real repository: intent-to-add file staged two
  of three lines, one unstaged again, unstaging all refused, worktree untouched; working-tree
  deletion staged one removed line; staged deletion one line unstaged); 54 Git route tests and
  the webui-server typecheck PASS; desktop suite **579 PASS**, typecheck and Biome PASS.
- No native step yet.

### Goal budgets

- Commit `6c93da60b`. A Goal run takes an optional `budget` (`maxTasks`, at most 10,000, and
  `maxMinutes` of active run time, at most a week), saved with the graph together with its
  usage (`budgetUsage`: tasks started, active run time), so both survive restarts. Before each
  task starts the run counts the time since the previous check and compares; at a limit it stops
  the orchestrator, which leaves that task pending (not failed), ends the run `stopped` with
  "Budget reached: …" as the run error and in `goal.stopped`, saves, and releases the lease.
  `goal.resume` accepts a new `budget` (blank keeps the saved one); continuing clears the old
  budget message. Run time accrues only while a run is active: the stretch since the last task
  start is not counted when the operator stops the run by hand.
- The desktop start form has "Task limit" and "Run-time limit (minutes)", the detail shows
  "Budget: 3 of 10 tasks · 12 of 60 min", and a stopped or failed Goal offers new limits next
  to Resume.
- Not a cost or token budget: the worker's provider usage is not attributed to Goal tasks yet.
- Checks: RED then GREEN in the new `goal-run-budget.test.ts` (a real `startGoalRun` with two
  dependent tasks and `maxTasks: 1` runs one, stops with the reason and leaves the second
  pending; a resume with the saved budget runs nothing; a raised budget completes and clears
  the error); `goal-budget.test.ts` (limits, persistence round-trip; written together with the
  change); 83 webui-server Goal tests, 217 goal package tests and both typechecks PASS (goal
  `dist` rebuilt); desktop suite **581 PASS**, typecheck and Biome PASS.
- No native step yet.

### Text cuts inside a context message and a draft token estimate

- Commit `d438b6478`. The engine's context editor already validated range removals inside a
  message's string content or text blocks; the desktop now offers them. "Trim text" shows each
  editable text of a message read-only; the selected part is added as a cut (empty and
  overlapping selections are refused). Cutting a user message also removes the replies it
  produced, as the engine requires, and the proposal sends exactly the cut messages plus the
  removal plan. Before checking, the dialog shows an estimate of the request tokens after the
  edit (removed messages at their reported tokens, cut text at one token per 3.5 characters, the
  engine's own estimator); the checked figure comes from the engine.
- Checks: model tests (texts, overlap refusal, pairing, exact proposal, estimate); a new
  webui-server test feeds the desktop model's proposal from a real snapshot into
  `applyContextEditorProposal`, which accepts and applies it (47 context editor tests PASS);
  desktop suite **584 PASS**, typecheck and Biome PASS.
- Native step written (`native-composer-resources.mjs`: cut the first characters of a message,
  check and apply); **not run**.

### Context mode authoring

- Commits `7d571d76c`, `4f472c51c`. The context panel lists the engine's context modes
  (`context.modes.list`) with their warning, compaction and hard levels and the recent turns
  they keep, switches the conversation to one (`context.mode.switch`), and creates, edits and
  deletes project custom modes (`context.mode.create/update/delete`). Built-in modes stay
  read-only, as in the engine. The form takes levels as percentages of the window and checks
  the engine's rules first (rising warn ≤ compact ≤ hard within 0–100 %, whole non-negative
  turn and token counts, a plain ID). Deleting a mode in use returns those conversations to the
  default mode (engine behaviour, stated in the button title).
- Checks: model tests; a new webui-server test stores, updates and reloads a mode through the
  real custom mode store exactly as the desktop form builds it; desktop suite **586 PASS**,
  typecheck and Biome PASS.
- Native step written (`native-composer-resources.mjs`: create, use and delete a mode);
  **not run**.

### Compaction feedback

- Commit `5ad585af9`. `context.compacted` also carries what the compactor reported: full-request
  tokens before and after, its own quality check (`ok` and issues), and the digest the collapsed
  turns became (first 20,000 characters, with `digestTruncated`; the session log keeps all of
  it). After "Compact context" the panel shows message and request tokens, each reduction by
  kind (old tool output replaced with receipts, older turns summarized, turns selected and
  collapsed), a flagged quality check as an alert, and the digest on request.
- Checks: RED then GREEN in `session-handlers.gaps.test.ts` (38 tests); model test for the
  reply; webui-server typecheck PASS; desktop suite **587 PASS**, typecheck and Biome PASS.
- Native step written (`native-composer-resources.mjs`: compaction shows its result region);
  **not run**.

### Session reasoning mode and preserve controls

- Commit `c4cf6342f`. `provider.models` rows now carry `reasoningControls` (the catalog's reasoning
  default, whether reasoning can be switched off, and whether earlier reasoning can be kept:
  `unsupported`, `optional` or `always_on`), and only when the model's reasoning policy is
  known. Beside the effort chip the composer then offers the session reasoning mode (Auto/On,
  and Off only where switching off is documented or already chosen; hidden for always-on
  models) and "Keep reasoning" only where preserving is optional. Both write the existing
  session-scoped `reasoningMode`/`reasoningPreserve` preferences and are confirmed by reading
  the session back. Unknown policy offers no control.
- Checks: `custom-model-reasoning.test.ts` extended for the row field (written with the
  change; no separate RED); composer model test for the projection; webui-server typecheck
  PASS; desktop suite **588 PASS**, typecheck and Biome PASS.
- No native step yet: the native fixture models carry no documented reasoning policy.

### Adding and removing vector memory entries

- Commit `d45f71906`. Vector Memory gains "Add an entry" (text up to 20,000 characters and tags,
  through the existing `POST /api/vector-memory/store`; the reply says whether a vector was
  computed) and "Remove" with confirmation on each search hit (`DELETE
  /api/vector-memory/store/:id`; a reply of `removed: false` is reported, not hidden). Hits
  linked to a SAGE record are not removable here, because the SAGE mirror would restore them;
  the record is retired in SAGE Memory instead. Status counts refresh after each change.
- Checks: tags parser test; the engine routes keep their existing handler tests; desktop suite
  **589 PASS**, typecheck and Biome PASS.
- The pre-commit hook regenerated and committed the architecture evidence with this commit, so
  `check-architecture-health` passes again. It left the generated files staged with their
  previous content; only those index entries were reset to the commit (working tree untouched).
  The Core API snapshot remains stale because regenerating it would capture another session's
  uncommitted CLI imports.
- No native step: the native fixture project has no vector provider enabled.

### Line staging for untracked files

- Hunk review in the unstaged layer now covers an untracked text file. When Git reports no diff
  and `git ls-files --others --exclude-standard` lists the path (ignored files are not offered),
  the engine builds the addition patch from the file content: one `@@ -0,0 +1,N @@` hunk, mode
  `100644` (or `100755` for an executable file outside Windows), with the end-of-file newline
  marker when the file has none. It then follows the added-file path above (`linesOnly`, index
  content written as a blob). Empty files, files over 1 MiB, files containing NUL bytes and
  invalid UTF-8 keep the whole-file controls. Symbolic links and project containment are
  checked as before. The patch identity covers the generated text, so an edit after review is
  refused as stale.
- The desktop needed no change: it already opened hunk review for untracked files and renders
  `linesOnly` hunks with line selection only.
- Checks: RED (`expected [] to have a length of 1`) then GREEN in `git-hunks.test.ts`. On a real
  repository, one of three lines of an untracked file is staged, the index holds only that line
  and the file is unchanged on disk; an ignored file offers no hunks. The earlier assertion that
  an untracked file offers no hunks recorded the old limitation, so it now expects the single
  line-only addition hunk. 54 Git route tests, the webui-server typecheck and Biome PASS.
- No native step yet.

### All-or-nothing bulk copy

- `files.copy_many { items: [{ from, to }] }` → `files.copied_many`, advertised as the
  `files.batch-copy` capability. Every item is checked before anything is written: inside the
  project, not the root, source present, target absent with an existing parent folder, not into
  itself, no two targets overlapping and no target inside a selected source. The sources are
  measured first: a symbolic link (or junction) anywhere inside refuses the batch, and one copy
  is limited to 5,000 entries and 256 MiB. Each item is then copied (recursively, without
  overwriting, timestamps kept) to a hidden `.wrongstack-copy-<tag>-<n>` name beside its target.
  Only when every copy is complete are they renamed into place, with the move batch's reverse
  rollback; any failure removes the hidden copies and reports that nothing was changed.
- Desktop: with the capability, the bulk copy dialog sends one `files.copy_many` (any file type,
  not only text) and explains the all-or-nothing rule; older engines keep the per-item text copy
  and its help text. Copying a folder into itself is now refused in the dialog as it is for moves.
- Checks: `file-batch-mutations.test.ts` (real folders: a batch with one existing target copies
  nothing; into-itself, duplicate-target and target-inside-source batches refused; a file and a
  nested folder copied with sources intact and no hidden name left; a folder containing a
  junction refused). These tests were written after the implementation, so there was no
  separate RED run. A failure in the middle of copying is not reproduced by a test. The
  webui-protocol suite **261 PASS**, the webui-server typecheck and Biome PASS. Desktop
  `file-bulk-copy.test.ts` (dialog text by capability, into-itself refusal); desktop suite
  **591 PASS**, typecheck and Biome PASS.
- Native: `native-file-bulk.mjs` now expects the batch path (a refused batch with one existing
  target, then a full copy without hidden leftovers); the per-item expectation was replaced
  because the native run uses the current engine. Not run yet.

### Vector embedding coverage and reindexing

- `GET /api/vector-memory/status` now includes `coverage {entries, covered, missing}`: entries
  with a vector usable by the active provider and dimensions (the store's existing
  `embeddingCoverage`, so vectors from an earlier provider count as missing).
  `POST /api/vector-memory/reindex { onlyMissing?: boolean }` (access token as the other vector
  routes) runs the store's `reindexAll` under its file lock and answers
  `{processed, errors, coverage}`. A provider failure on one entry is counted in `errors`;
  a malformed body is 400 and a host without a store is 503.
- Desktop: the vector panel in Knowledge shows "N of M entries have a vector for the active
  provider" and, when some are missing, says they are not found by semantic search and offers
  "Embed N missing". "Re-embed all…" asks for confirmation first, since it calls the provider
  once per entry. The result line reports embedded entries, failures and the coverage that
  remains, and the status is read again. Older engines without `coverage` show no control.
  The panel stays separate from SAGE.
- Checks: webui-server `vector-memory-reindex.test.ts` with a real store and a provider that is
  offline when the entry is stored. RED first: status had no `coverage`. Then GREEN: coverage
  1/0/1, an invalid `onlyMissing` is 400, the missing reindex embeds 1 with coverage 1/1/0, and
  no store gives 503. The status mock in `vector-memory-handlers.test.ts` gained the real
  store's `embeddingCoverage`. Vector route tests: 54 PASS. Typecheck and Biome PASS.
  Desktop `vector-memory-reindex.test.ts` was written with the change (coverage parsing,
  outcome text, buttons by coverage). Desktop suite **594 PASS**, typecheck and Biome PASS.
- No native step: the native fixture project has no vector provider enabled.

### Edit and resend a rewound prompt

- The core rewinder already returns the rewound prompt's text (`promptText`, from the
  `user_input` recorded just before the checkpoint; text blocks only). The TUI used it, but
  `session.rewind` in webui-server did not forward it. The rewind result now carries
  `rewind.promptText` when the journal has it.
- Desktop: the "Rewind completed" result shows the rewound prompt with "Edit and resend" and
  "Copy prompt". With an empty composer, the text goes into the composer draft and the chat
  tab opens once the draft save is confirmed. With unsent composer text, it asks first:
  "Replace it with this prompt" or "Keep current draft". Attached files and images are not
  restored, and the panel says so. Sending stays the normal composer action.
- Checks: RED then GREEN in webui-server `session-recovery-desktop.test.ts` (a real journal
  with the prompt recorded before its checkpoint; the rewind result returns the whole text past
  the 80-character preview). Recovery route tests 6 PASS; typecheck and Biome PASS. Desktop:
  `session-recovery.test.ts` (model reads `promptText`, empty when absent) and
  `rewound-prompt.test.ts` (render: text, actions, attachment note, no replace choice before
  asking) were written with the change. Desktop suite **595 PASS**; typecheck and Biome PASS.
- Native: `native-session-recovery.mjs` checks the rewound first prompt, the ask-before-replace
  choice and keeping the draft (the later draft-preserved assertions still hold). Not run yet.

### One-step retry of the newest prompt

- Core: `rewindToCheckpoint` now also reports `promptHasAttachments` (whether the rewound
  `user_input` carried image or document blocks that `promptText` leaves out). The contract
  type `RewindResultExtended` gained the optional field. webui-server forwards it with
  `promptText`.
- Desktop: History & recovery has "Retry last prompt". It opens the same reviewed rewind
  confirmation for the newest checkpoint ("Undo prompt N and send it again?", "Rewind and send
  again"), with the same journal-revision and checkpoint checks. After the rewind, the text is
  sent again only when it was recorded, every file was restored and the prompt had no
  attachments. The send is a `user_message` acknowledged by the engine (`session.user-ack`
  required). Otherwise nothing is sent and the panel says why; Edit and resend stays available.
  The newest checkpoint is not offered when its prompt index also appears earlier: the engine
  cuts at the first occurrence, which would take back more than one prompt.
- Checks: RED then GREEN in core `session-rewinder.test.ts` (an image block gives `true`, a
  text prompt `false`); 24 rewinder tests PASS. webui-server `session-recovery-desktop.test.ts`
  6 PASS, typecheck and Biome PASS. Contracts and core were rebuilt for the dependent
  typecheck. The Core API snapshot was not regenerated; it is still blocked by another
  session's uncommitted CLI work. Desktop `session-recovery.test.ts` (newest-checkpoint choice
  with a repeated index, send/no-send reasons) was written with the change. Desktop suite
  **596 PASS**, typecheck and Biome PASS.
- No native step yet: a native retry sends a second real local-model turn, which the existing
  recovery scenario's later counters do not expect. It is planned for the final native pass.

### Goal token budgets

- `@wrongstack/goal`: `GoalBudget.maxTokens` (whole number, up to 10^12) and
  `GoalBudgetUsage.tokens`. Usage saved before this change has no `tokens` and counts as 0.
  `goalUsageTokens(usage)` counts one provider response as fresh input plus output plus
  cache reads and writes; negative or non-finite fields count as 0. Like the other limits,
  the token limit is checked before each task starts, so the task that crosses it finishes.
  The run then ends `stopped` with "Budget reached: N of M provider tokens used." and is
  resumable with a raised limit.
- webui-server: `executeGoalTask` subscribes to `provider.response` on the task agent's own
  event bus while that task runs: the isolated worker's bus, or the host agent's bus on the
  fallback path. A throwing observer cannot break the task, and a factory result without a
  bus (some embedders' fakes omit it despite the type) is not metered instead of failing. `startGoalRun` adds the reported
  usage to `budgetUsage.tokens`, which is persisted and broadcast with the Goal state as
  before. Currency cost budgets are not implemented: they need a per-model price that every
  provider reports.
- Desktop: "Token limit" in the Goal form and a "Tokens" field next to the resume limits; the
  budget line shows "9,000 of 50,000 tokens".
- Checks: RED then GREEN in webui-server `goal-run-budget.test.ts` (each task reports
  400 + 500 + 200 tokens against a 1,000-token budget; the second task does not start, usage
  is 1,100 and the run is `stopped` with the reason). The goal package `goal-budget.test.ts`
  (parsing, counting, the message, older usage without tokens) and the desktop
  `goal-budget-model.test.ts` were written with the change. All 84 webui-server Goal tests
  PASS; the webui-server and goal typechecks PASS. Desktop suite **597 PASS**,
  typecheck and Biome PASS.
- No native step: the native Goal fixture uses the local provider without a token budget; the
  token path is covered by the run test above.

### MCP secret environment and header administration

- `@wrongstack/mcp`: `updateMcp` (and `addMcp`) now restore masked header values the way they
  already restored masked env values: a header sent back as `MCP_ENV_MASK` keeps its stored
  value, a mask for an unknown key is dropped, and a key left out is removed. `listMcp` now
  projects `headers` (raw, as it already did for env).
- webui-server: the `mcp.list` view shows `headers` with every value masked; header values
  are credentials far more often than not. Env keeps its existing key/value secret detection.
  New capability `mcp.masked-headers`: an older engine would store the mask literally, so the
  desktop edits these maps only when the capability is advertised.
- Desktop: the MCP connection editor has an Environment section (and HTTP headers for remote
  transports or when headers exist). Each stored key can be kept, replaced (password input) or
  removed, and new keys added. Names are validated: env identifiers, header token characters,
  duplicates (case-insensitive for headers). Values cannot be empty, longer than 4,096
  characters, the reserved mask, or a header value with line breaks. Before saving, the
  connection is read again; if the stored map changed, the save is refused and the edit kept.
  After saving, keys and visible values are read back. Hidden values are never received or
  rendered. The older "Stored environment names" list remains for engines without the
  capability.
- Checks: RED then GREEN in mcp `manage.test.ts` (a masked `Authorization` kept, a header
  added, an omitted header removed, `listMcp` projects headers); the whole mcp suite
  **1112 PASS**. RED then GREEN in webui-server `mcp-env-redaction.test.ts` (header names
  shown, every value masked, the secret absent from the serialized view); MCP route tests 16
  PASS, typecheck and Biome PASS. webui-protocol 261 PASS. Desktop `mcp-secret-map.test.ts`
  (payload for keep/replace/remove/add, validation, no hidden value rendered) was written with
  the change. Desktop suite **600 PASS**, typecheck and Biome PASS.
- No native step yet: the native MCP fixture has no secret-bearing connection. Planned for the
  final native pass.

### MCP OAuth sign-in

- The engine already had the MCP OAuth flow over the WebSocket: `mcp.auth.status`,
  `mcp.auth.login`, `mcp.auth.logout` (login and logout cross the trust boundary), dynamic
  client registration and a loopback redirect receiver on the engine's machine. The desktop
  did not use it.
- Desktop: each remote (URL) connection in Connected tools has an "Authorization" panel. The
  status is read only when the panel is opened, and shows signed-in scopes, token expiry and
  whether a refresh is possible. "Sign in" sends `mcp.auth.login` with an optional client ID
  and scopes. It opens the returned authorization page in the system browser only when it is
  https (or loopback http), and also offers it as a link. The panel then polls
  `mcp.auth.status` every 2 seconds until it is `authorized`, leaves `pending`, or reaches
  the engine's pending expiry (10 minutes when none is reported). "Stop waiting" stops
  polling. "Sign out" asks first and says the provider may keep its grant, because the
  engine's logout removes only the local credentials (RFC 7009 revocation is not
  implemented). Refusals arrive as `mcp.operation_result` and are shown. Tokens never reach
  the window.
- Checks: desktop `mcp-auth-model.test.ts` (status parsing ignores extra fields, summaries
  for each state, expiry and refresh, the https/loopback rule, scopes, no status request
  before the panel opens). It was written with the change. Desktop suite **604 PASS**,
  typecheck and Biome PASS. No engine change.
- No native step yet: it needs a real or fixture OAuth authorization server. Planned for the
  final native pass.

### Mailbox unread notice on the project overview

- The project overview's Mailbox entry shows "N unread · newest from X: subject" when
  messages nobody has read are waiting. The count is read with
  `mailbox.messages {unreadOnly: true, limit: 100}` when the overview opens, and again 300 ms
  after each `mailbox.event` (the `mailbox.*` broadcast, which also covers
  `mailbox.received`). A full page shows "100+". Completed messages and messages with a read
  receipt are not counted. "Unread" means the mailbox's aggregate view (nobody has read it);
  it does not prove that a worker acted. A failed read hides the notice, and the Mailbox page
  keeps reporting errors. No engine change. System (OS) notifications are not added: they
  would need a new Tauri notification plugin dependency.
- Checks: desktop `mailbox-unread.test.ts` (unread-only counting, newest by timestamp with
  numeric and ISO stamps, fallbacks, "100+") was written with the change. Desktop suite
  **606 PASS**, typecheck and Biome PASS.
- No native step yet; planned for the final native pass with a mailbox fixture message.

### Kanban boards from a task list

- The engine's `kanban.generate` (board from text: each non-empty line becomes a task in the
  first column with medium priority, with one leading "-", "*" or "#" removed) was unused by
  the desktop. The board dialog now offers "An empty board" or "Tasks from a list". The list
  mode previews the tasks exactly as the engine will parse them (first 50, with a count), says
  that nothing else is inferred, and creates the board with one `kanban.generate`. The new
  board then opens. No model is involved; model-generated decomposition remains open.
- `BoardDialog` moved out of `ProjectKanban.tsx` into `KanbanBoardDialog.tsx` (703 → 644
  lines).
- Checks: desktop `kanban-board-dialog.test.ts` (line parsing matches the engine's
  `parseLinesIntoTasks`, blanks, single-marker removal) was written with the change. Desktop
  suite **607 PASS**, typecheck and Biome PASS. No engine change.
- No native step yet; planned for the final native pass.

### Managed worktrees page

- The engine's worktree surface (`worktree.state`, `worktree.scan` → `worktree.orphans`,
  `worktree.diff`, `worktree.merge`, `worktree.remove`, `worktree.cleanup`; managed
  `wstack/ap/*` branches only, every change refused while a run owns the worktree or another
  process runs SDD) had no desktop UI. A project page "Worktrees" (overview link) shows:
  - worktrees in use by runs: owner, status, base, size, conflicts and last error;
  - leftovers no live run owns: a checkout or a branch without one.
- Each worktree offers "View changes" (commits ahead and uncommitted per-file counts). For
  leftovers: "Merge" into its base branch in the project checkout (confirmation; conflicts
  are listed), "Remove" (confirmation, says uncommitted work is lost), and "Clean up all
  leftovers", disabled with the engine's reason while a run is live. Results are broadcast
  without request ids. The page shows the first result frame newer than the one seen when the
  request was sent, and treats it as the newest result, not proof of ownership.
- The desktop never creates worktrees, and this work did not create any; the page only acts
  on worktrees the engine already manages.
- Checks: desktop `worktree-model.test.ts` (state/leftover parsing, cleanup/merge outcome text
  including refusals and conflicts, diff summary, initial render) was written with the change.
  Desktop suite **610 PASS**, typecheck and Biome PASS. No engine change.
- No native step yet: it needs a fixture project with a leftover managed worktree. Planned for
  the final native pass.

### Configuration check (config doctor)

- The engine's `config.doctor` was not used by the desktop. It compares the active profile
  configuration with the canonical defaults (missing settings added, settings with an
  incompatible JSON type replaced; provider and model never invented), and when applying,
  first writes a timestamped backup of the exact file.
- Desktop: Settings → Provider diagnostics has "Configuration check". It previews the changes
  (path, added or replaced) and repairs them after a confirmation. The confirmation names the
  file and says that unsaved edits in open settings forms are not included. The result shows
  the backup path, and the settings page then says to reload its forms before saving.
  Engine refusals (doctor unavailable, unreadable file) are shown.
- Checks: desktop `config-doctor.test.ts` (result parsing, no invented apply, backup path) was
  written with the change. Desktop suite **611 PASS**, typecheck and Biome PASS. No engine
  change. No native step yet: an apply writes the real profile configuration, so the native
  pass needs an isolated profile.

### Goal run revert

- The engine's `goal.revert` (stop the run, remove its managed worktrees, revert every commit
  made on the base branch since the baseline captured for the run with new revert commits,
  then clear the run) had no desktop control, and clients could not tell when it would work.
  The Goal state now carries `revert: {branch, sha}` when this engine holds the baseline and
  worktree manager for the run, and `revert: null` otherwise. A baseline saved in an older
  graph is not reported, because the handler would refuse it.
- Desktop: "Revert run" appears next to the run controls only with a reported baseline. The
  confirmation names the branch and short sha, says revert commits are added (history is not
  rewritten) and that other commits on that branch since the baseline are reverted too. The
  result line reports the reverted count or the engine's refusal. `goal.reverted` has no goal
  id, so the first result newer than the request is shown.
- Checks: RED then GREEN in webui-server `goal-ws-handler.gaps.test.ts` (a run without a
  baseline reports `revert: null`); all 92 Goal/AutoPhase tests PASS, typecheck PASS. The
  positive path (a captured baseline) needs a Git fixture and is not covered by a new engine
  test. Desktop `goal-revert.test.ts` (baseline validation, hidden without one, outcome text)
  was written with the change. Desktop suite **613 PASS**, typecheck and Biome PASS.
- No native step yet: a native revert needs a disposable Git fixture project.
- Side effect: running Biome on `project-goals.css` reformatted the whole file (it was compact
  one-line CSS that already failed Biome's format check). The commit therefore carries a
  formatting-only rewrite of that file besides the new rules; no rule changed.

### Instruction presets (system prompt presets)

- The engine's `system_prompt.presets.*` operations (get, create, save, activate, delete,
  validate, preview) were not used by the desktop. A preset is an edited copy of one built-in
  instruction variant (Lite, Standard, Pro, Scout, Quick), kept in the profile and selected per
  variant for the profile or for this project (the project choice wins).
- Desktop: Settings → Instructions has "Instruction presets". For each variant it shows what is
  in use here (built-in, profile or project) and offers profile and project choices (choosing
  "Built-in instructions" / "Use the profile choice" clears that scope). Presets can be
  created from a built-in variant, edited, checked (`validate`), previewed against the current
  session's tools and tier (`preview`, newest request only), saved, and deleted after a
  confirmation. Saves send the read revision, so the engine refuses a preset changed
  elsewhere. When the built-in text changed since a preset was based on it, the editor shows
  the current built-in text, and saving with "I reviewed the updated built-in text" records it
  as the new base without changing the preset text. Engine errors arrive in the reply's
  `error` and are shown.
- Checks: desktop `system-prompt-presets.test.ts` (catalog parsing and unknown variants,
  project-over-profile selection, issues) was written with the change. Desktop suite
  **616 PASS**, typecheck and Biome PASS. No engine change. No native step yet; it writes the
  profile's instruction files, so the native pass needs an isolated profile.

### Agent todo list in the conversation

- The engine broadcasts the session's todo list (`todos.updated`, also answering `todos.get`)
  and offers `todo.update`, `todos.remove` and `todos.clear`. The desktop showed no todo list.
  A collapsible "Todo list" panel above the composer now shows progress ("1 of 3 done ·
  <active item>") and the items. While the agent is not running, an item's status can be
  changed or the item removed. The list can be cleared after a confirmation, but only when it
  holds no Kanban-bound items, which the engine refuses to change by hand. Such items are
  labelled as board tasks and have no actions. Engine refusals are shown.
- Checks: desktop `session-todos.test.ts` (parsing, managed items, progress, no panel without
  todos, no actions or clear for Kanban-bound items) was written with the change. Desktop
  suite **618 PASS**, typecheck and Biome PASS. No engine change.
- No native step yet; planned for the final native pass (a real turn that writes todos).

### Model fallback in the desktop engine

- Finding: the standalone engine (`startWebUI`, which the desktop runs) never registered
  `createFallbackModelExtension`. Only the CLI did. Configured fallback chains and profiles
  therefore never engaged in the desktop, and per-tab agents (`new Agent` without
  `extensions`) had no fallback extension anywhere.
- Engine (commit `2da90dc34`, implemented by a subagent and reviewed here):
  - The CLI's fallback gate moved unchanged to `@wrongstack/runtime` (`createFallbackGate`);
    `packages/cli/src/wiring/fallback-gate.ts` re-exports it. Biome also re-sorted the existing
    exports of `runtime/src/index.ts`, which already failed its ordering check.
  - New `webui-server/src/server/conversation-fallback.ts`. `installConversationFallback`
    gives the template agent (`backend-services.ts`) and every per-tab agent
    (`create-session-agent-manager.ts`) their own extension instance: separate cooldown and
    sticky state per tab. It uses the gate (7 s default), the live config, the profile
    manager and status tracker from the container.
  - The primary a tab restores is the tab's own last choice, recorded in context meta
    `fallbackPrimaryTarget` on every model switch (`model-switch-core.ts`,
    `applyEmbeddedModelSwitch`). It is not the global selection, which any tab's switch moves.
  - Fallback hops build providers with `buildConversationProvider`: the provider entry, proxy
    routing and catalog capabilities, now shared with the live model switch, which builds
    identically. It persists nothing and changes no context.
  - The memory-curator call still excludes `fallback-model`.
- Desktop: `FallbackPicker` shows above the composer while the gate waits
  (`provider.fallback_pending`). It names the failed model and status, and counts down to the
  first candidate. "Switch now" sends `autoSwitch`; picking another candidate sends
  `model.fallback_choice` with that model. It hides once answered or once the countdown has
  passed.
- Checks:
  - RED: `expected [] to include 'fallback-model'`, then GREEN in webui-server
    `session-agent-fallback-model.test.ts`. A real Agent, Context, EventBus, registries and
    `createSessionAgentManager` are used, with only the providers faked. A non-leader tab
    emits `provider.fallback_pending` with its own sessionId and is answered by the fallback;
    tabs fail over independently; the next turn restores the tab's own primary.
  - Rechecked here: those tests plus backend-services, registry and model-switch/fallback
    suites 32 PASS; runtime gate 3 PASS; CLI fallback-gate 9 PASS; webui-server typecheck
    PASS. The subagent reported the full webui-server suite as 3384/3385, the one failure
    being `protocol-contract.test.ts`. That count assertion was left stale by this session's
    earlier protocol additions (`session.redo`, three batch file types and their replies) and
    is fixed in `8a42f7a66`.
  - Desktop `fallback-picker.test.ts` (request parsing, deadline, expired request hidden) was
    written with the change. Desktop suite **620 PASS**, typecheck and Biome PASS.
- Limits: listed in the next-steps follow-up (CLI-hosted per-tab agents; no context-window
  refresh on a hop). No native step yet: it needs a provider fixture that fails retryably.

### Brain decisions and direct questions

- `brain.status` (ceiling, mode, decision log filtered to this conversation plus unattributed
  entries, with the deciding tier when recorded) and `brain.ask` (a direct question to the
  configured arbiter, answered with `brain.answer`) were not used by the desktop. Settings →
  Brain now ends with "Decisions": the current auto-decision ceiling and mode (read-only),
  the 50 newest decisions, and "Ask the Brain", which shows an answer, the question it would
  hand to you, or a refusal. Asking can cost a provider call, as the Brain decides.
  `brain.risk` is deliberately not offered: it changes only the live in-memory ceiling and
  is not persisted.
- Checks: desktop `brain-decisions.test.ts` (status parsing, newest-first order, each decision
  type) was written with the change. Desktop suite **622 PASS**, typecheck and Biome PASS. No
  engine change. No native step yet.

### Session plan and task lists

- The engine keeps a per-session plan (`plan.get`, `plan.item.update`, `plan.updated`) and
  task list (`tasks.get`, `task.update`, `tasks.updated`). The desktop showed neither. Next
  to the todo list above the composer, collapsible "Plan" and "Tasks" panels now appear when
  they have items. They show progress, and each item's status can be changed while the agent
  is not running: plan open/in progress/done, task pending/in progress/blocked/review/
  failed/completed. An unknown stored status is kept as an option, not overwritten. Engine
  refusals are shown. Applying plan templates is not offered: the engine exposes no list of
  template names.
- Checks: desktop `session-worklist.test.ts` (plan and task parsing, empty state, progress and
  controls) was written with the change. Desktop suite **624 PASS**, typecheck and Biome PASS.
  No engine change. No native step yet.

### Jev (TypeSafe) settings

- The engine's `jev.get/set/test/check` (account route, key, model, endpoint, timeout,
  per-judgment switches, content logging, a connection test and an account check of each
  judgment; replies `jev.state` without secret values, provider errors replaced by generic
  messages) had no desktop UI; the WebUI has one. Settings → Brain now includes "Jev
  judgments":
  - enable/disable;
  - account status and key source (stored, environment or not set);
  - route, model, custom endpoint and timeout, with an explicit save;
  - a password field that writes a new key to the profile's encrypted configuration, and
    "Remove stored key";
  - each judgment's switch and readiness;
  - content logging;
  - "Test connection" and "Check judgments", with the report of passed and failed cases.
  Recent engine activity is shown with time, outcome, duration and reason. Engine messages
  and errors are shown.
- Checks: desktop `jev-settings.test.ts` (state parsing including checks, activity and
  defaults) was written with the change. Desktop suite **625 PASS**, typecheck and Biome PASS.
  No engine change. No native step: it needs a TypeSafe account.

### Saved provider endpoint check

- `provider.probe` (an OpenAI-compatible `/v1/models` request to a saved connection's base URL
  with its active key; replies with status, HTTP status, time, model count and scrubbed
  detail, and never throws) had no desktop control. Each saved connection in Providers &
  models now has "Check endpoint" (8 s timeout). The result line says reachable, unreachable,
  timed out, HTTP error, unexpected response, or "no endpoint URL" for built-in providers.
  It is a reachability check only: no prompt is sent and it does not prove a model works.
  A failed probe arrives as an `ok:false` reply, which the transport raises; the status in
  that reply is still shown.
- Checks: desktop `provider-probe.test.ts` (outcome text for success, failure and built-in
  providers) was written with the change. Desktop suite **626 PASS**, typecheck and Biome
  PASS. No engine change. `provider.clear_models` / `provider.undo_clear` are still not
  offered: the desktop does not show the saved model allowlist they change.

### MCP tool refresh

- `mcp.discover` (restart a connection and, for a lazy server, wake it so the tool list comes
  from the live server rather than its cached manifest; trust-boundary checked) had no desktop
  control. Each enabled connection in Connected tools now has "Refresh tools". The engine's
  `mcp.operation_result` message ("Discovered N tools from …" or the failure) is shown, and
  the list is read again. No new test: this wires an existing action through the existing
  `action` helper. Desktop typecheck and Biome PASS. No engine change.

### Conversation continuation mode and auto-continue

- `autonomy.switch` had no desktop control and suggested next steps were never continued
  automatically. The composer toolbar now has a continuation-mode select (Manual, Suggest next
  steps, Continue automatically, Eternal, Eternal parallel). Only the user changes it; the
  engine also saves the choice as the default for new conversations, which the control's title
  says. The desktop never switches the mode itself.
- When a turn ends with suggestions, the mode is `auto`, YOLO or YOLO+ is on and the
  consecutive automatic continuations are below `autoProceedMaxIterations` (0 = unlimited, the
  engine's value when unset), a 5 s countdown submits one step: the one marked `auto`, else the
  first. The marker is a preference, not a gate (WebUI parity). Cancel, typing a draft, adding
  a reference or attachment, a pending question or approval, or a new set of suggestions stops
  it. Any message the user sends resets the count.
- Checks: desktop `autonomy-model.test.ts` (mode/YOLO/limit parsing, the gate, the `auto`
  preference, the countdown and mode list markup) was written with the change; no separate RED
  run. Desktop suite **630 PASS**, typecheck and Biome PASS. No engine change. The countdown is
  not in a native scenario yet (native runs are batched at the end).

### Agent mode per conversation

- `modes.list` / `mode.switch` had no desktop control. When the engine has installed modes, the
  composer toolbar shows an agent-mode select (Default mode plus each installed mode; the title
  is the mode's description). It is disabled while the agent runs. The engine records the
  switch as `mode_changed` in this conversation's transcript and re-announces the session with
  the new mode; the control prefers that announced mode and otherwise the mode store's active
  one. An engine without a mode store, or with no installed modes, shows nothing.
- Checks: `agentModes` parsing was added to `autonomy-model.test.ts` with the change; no
  separate RED run. Desktop suite **631 PASS**, typecheck and Biome PASS. No engine change.

### Background services

- `connections.health` was only a raw catalog query and `connections.service_action` had no
  control. Settings → Health now lists the project's background services (session catalog,
  Chronicle, code index, memory, Kanban, mailbox, plus the WebUI transport and governance) with
  status, release, owner pid and last error. A service that runs a different release than the
  engine says so. Services the engine controls have Restart and Stop (Stop asks first); the
  WebUI transport and governance (`control: 'none'`) have none. The engine's policy authorizes
  each action and a refusal is shown; the list is read again after every action.
- Checks: desktop `background-services.test.ts` (report parsing, which services are
  controllable) was written with the change; no separate RED run. Desktop suite **632 PASS**,
  typecheck and Biome PASS. No engine change. Not in a native scenario yet.

### Saved connection models and endpoint

- `provider.update`, `provider.clear_models` and `provider.undo_clear` had no desktop control,
  and the saved model allowlist was not shown. Each saved connection in Providers & models now
  has "Models and endpoint": the allowlist (or "all catalog models") and the endpoint override.
  Edit takes a model list (lines or commas) and an endpoint URL; only changed fields are sent,
  and an empty list clears the allowlist instead of saving an empty one. "Allow every catalog
  model" clears it, with an Undo that restores the previous list while the panel stays open.
  The engine validates the endpoint (the same check `provider_manage` uses) and reports
  refusals; family, environment variables and cloud settings are not edited here.
- Checks: desktop `provider-connection-wiring.test.ts` (list parsing, the saved allowlist and
  endpoint projection) was written with the change; no separate RED run. Desktop suite
  **634 PASS**, typecheck and Biome PASS. No engine change.

### Agent browser live view

- `browser.live.*` had no desktop view. When the conversation's agent has a browser open, an
  "Agent browser" panel appears above the composer. Opening it starts `browser.live.watch`;
  closing it (or leaving the conversation) sends `browser.live.unwatch`. With several browsers a
  select chooses which one. The panel shows the page URL, the live picture, and the recent
  console and network entries from `browser.live.details`.
- Frames do not go through the conversation's event log. The engine screencast sends up to ten
  frames a second; the native bridge (`src-tauri/src/engine.rs`) keeps only the newest
  `browser.live.frame` in memory with a sequence number and never writes frames to
  `<session>.events.jsonl`. The panel reads it with the new host command
  `engine.browser_frame {id, after}` every 150 ms while open.
- Clicking the picture sends `browser.live.pick` with the normalized point (90 s timeout) and
  shows the element (tag, role, selector, text). "Add to message" appends the element context to
  the draft with the same untrusted-context note as WebUI. Unlike WebUI, the cropped element
  image is not attached. No input is sent to the page.
- Checks: cargo `engine::tests::live_browser_frames_bypass_the_event_log` and desktop
  `session-browser.test.ts` (list/details parsing, selection prompt) were written with the
  change; no separate RED run. Cargo engine tests 3/3, desktop suite **636 PASS**, typecheck and
  Biome PASS. No engine change. A native scenario needs a real agent browser and is part of the
  final pass.

### Browser and network access

- `browser.policy` (the `/browser` / `/network` command) had no desktop control, so a desktop
  user could not let the agent reach a local dev server. Settings → Tool access now has
  "Browser and network access": the browser setup line, the project's allowed private origins
  with Remove, an origin field with Allow, "Allow every loopback port" and "Install Chromium"
  (10-minute timeout, then the status is read again). The engine's own parser normalizes
  `localhost:3000` shorthand and saves the project policy file; the change applies immediately.
  The status is parsed from the engine's text reply; an unexpected format leaves the list empty
  and the engine's message is still shown.
- Checks: desktop `browser-network-policy.test.ts` failed RED first (the origin list after a
  save is not at a line start) and passed after the parser fix. Desktop suite **637 PASS**,
  typecheck and Biome PASS. No engine change.

## Final native acceptance pass (2026-10-30)

- Build: engine (`build:engine`), Tauri release (`tauri build --no-bundle`) and portable staging
  from the committed tree. Portable identity `ab54107ac8a6-0b0eda4acd3b`; bundled engine and
  portable checksums verified by the harness.
- Command, per scope: `bun apps/desktop-v2/tests/native-smoke.mjs --release --bundled [--scope]`
  for the default suite and all 31 scope flags (`composer`, `history`, `recovery`, `files`,
  `settings`, `sage`, `atlas`, `brain-policy`, `fleet-policy`, `execution-policy`,
  `refinement-policy`, `roster`, `fleet`, `automation`, `mcp`, `mcp-tasks`, `processes`, `goals`,
  `sdd`, `design`, `deadcode`, `techstack`, `kit`, `mailbox`, `models`, `model-profiles`,
  `model-draft-restart`, `chimera`, `chronicle`, `skills`, `usage`). The runner kept the machine
  awake (`SetThreadExecutionState`). Result: **32 of 32 exit 0**, 14:03 to 14:35. Logs:
  `.temp_files/desktop-v2-native/full3/`.
- The first pass on the earlier build (`329ad590e40c`) failed 7 scopes. Product defects found and
  fixed, each with a unit or handler test written RED first:
  - Engine: `context.modes.list` and `context.mode.*` replies did not carry the request id, so the
    desktop's context modes section never received an answer (`e5bed2da9`,
    `session-route-correlation.test.ts`).
  - Engine: a rewind or redo was acknowledged before its `messages_replaced` journal entry was
    flushed, so the journal revision the desktop read afterwards changed and the next rewind was
    refused as stale (`ca2e09e70`, `session-redo-flush.test.ts`).
  - Desktop: on Windows a process the user terminated reports exit code 1 without a signal and
    was shown as a failure; it is now "Terminated on request · exit code N" (`4cf29e80f`).
  - Desktop: the conversation stopped following when a panel opened under it or a card grew after
    rendering, so new approval actions could be out of view (`7d744e6ca`; observers keep the newest
    content in view while following). Covered by the native approvals step.
  - Engine diagnostics: a batch file source that cannot be read is reported with its real error
    instead of "does not exist" (`1c0598aa0`).
- Native steps that had never run since they were written and were corrected to the shipped
  contracts: Kanban save then reopen (wait for the inspector to close), bulk copy and bulk rename
  (both are all-or-nothing and processed items leave the selection), the attachment tray clears
  asynchronously after a send, the MCP window check ignores WebView2's downloads flyout, and
  Chronicle filter choices come from the applied filters (apply before choosing). The Chronicle
  file insight check now accepts any recent project file: the view lists the newest 200 file
  events and earlier steps push the review fixture out of it.
- Not established: the bulk folder copy failed twice with "bulk-dest/tree does not exist" and
  passed in every other run; the cause was not reproduced. The engine now reports the underlying
  error and the harness prints an open dialog's message before cleanup, so a recurrence is
  diagnosable. The pass does not cover screen readers, long localized labels, real concurrent
  multi-window stress, an installed-app replacement or hosted CI.
- Package checks after the fixes: desktop suite **637 PASS**, typecheck and Biome PASS on changed
  files; full `packages/webui-server` suite (`WRONGSTACK_VITEST_MAX_WORKERS=2`) **3387 tests /
  354 files PASS**; cargo engine tests PASS.

### Fallback model state follows the chain (2026-10-30)

- A fallback hop or a primary restore did not refresh the conversation's context window or the
  auto-compaction ceiling, and the desktop kept showing the primary model while a fallback
  served it. Changes:
  - `installConversationFallback` takes `onModelSwitch`; the leader's extension calls the
    engine's max-context updater with the new model on every hop and restore (`0ee2f3fce`).
  - The fallback extension now emits `provider.primary_restored` (new kernel event, broadcast as a
    server message and journaled as `model_switched` with reason `fallback`) when it moves back
    to the primary (`bcea42960`). `provider.fallback` was the only signal before, so no client
    could tell that the primary was serving again.
  - The desktop updates the shown provider and model on `provider.fallback` and
    `provider.primary_restored` for its own conversation (`e0454f923`).
- Checks, each failing RED first: `session-agent-fallback-model.test.ts` (the hook receives the
  hop target), core `fallback-resilience.test.ts` (restore announces from/to), desktop
  `engine-fallback-model.test.ts` (hop, foreign-session frame ignored, restore). Core
  `tests/core` **1075 PASS**, `webui-protocol` **261 PASS**, protocol contract (server catalog
  316) PASS, desktop suite **638 PASS**, typecheck of contracts/core/webui-server PASS.
- Still open: a CLI-hosted per-tab agent's context window on a hop (foreign CLI work), and
  native acceptance with a real failing provider.

### Intermittent bulk folder copy refusal: not reproduced

- The native bulk folder copy failed twice with "bulk-dest/tree does not exist" across about ten
  runs. A standalone loop calling the real `handleFilesCopyMany` 800 times (plain and `\\?\`
  project roots, with and without a recursive `fs.watch` on the project) never failed. The cause
  is still unknown; the engine now reports a non-missing `lstat` error as itself and the native
  harness prints the dialog message before cleanup, so the next occurrence is diagnosable.
- Resolved 2026-10-30, see "Bulk folder copy: Windows EPERM on the final rename" below.

### Message every live runtime of a project (2026-10-30)

- An HTTP audit of the engine routes against the desktop found one user-facing gap, the fleet
  broadcast (`POST /api/fleet/broadcast`); `/api/auth/status` and `/api/health` are transport
  routes and SAGE search is covered by `memory.sage.*`.
- The engine route chose its targets from the host process's own registered session and, when
  the host was not one (the standalone engine), fell back to every non-stale session of every
  project, so a broadcast could reach other projects' leaders. It now scopes by the host's own
  session's project, else the host project root, and addresses nothing when neither is known
  (`d4c35d2ce`, `fleetBroadcastTargets`, `fleet-broadcast-targets.test.ts`; the test was
  written with the change, no separate RED run).
- The desktop's Live fleet page has "Message all runtimes…" (`7a0217708`). It does not use the
  fleet route: it re-reads this project's runtimes, keeps the active and idle ones, and sends one
  high-priority steering message to each through the per-session mailbox route the single
  message already uses, then reports how many mailboxes received it and names the ones that did
  not. Delivery does not confirm execution, which the result says.
- Checks: desktop `fleet-broadcast.test.ts`, suite **640 PASS**, typecheck and Biome PASS;
  `api-router.gaps.test.ts` and the targets test PASS. Not in a native scenario yet.

### Tool work kept with each turn (2026-10-30)

- Tool activity was shown only while a run was active; once the turn ended it left the
  conversation and stayed only under Activity. The reducer now keeps each finished run's tool
  events (up to 120, from the 200-event live window) by the id of the answer that ended the run,
  and every such answer shows "Worked with N tool calls · read ×2 · edit" with failures counted;
  opening it shows the same compact activity view as the live run. The record is rebuilt from the
  event log on reload and cleared when a rewind replays the conversation. Turns restored from an
  older journal (no live events) show no summary.
- Checks: desktop `turn-tools.test.ts` (attachment to the answer, summary text, no record for a
  turn without tools) was written with the change; no separate RED run. Suite **641 PASS**,
  typecheck and Biome PASS. Not in a native scenario yet.

### Bounded conversation rendering (2026-10-30)

- Every message of a conversation was rendered as Markdown at once, so a long session grew the
  DOM without bound. The chat now renders the newest 150 messages; "Show 150 earlier messages
  (N not shown)" adds earlier ones without jumping to the end (following pauses, and the browser's
  scroll anchoring keeps the reader's place). The window resets when another conversation opens.
  Questions, approvals, run activity and the follow behavior are unchanged.
- This bounds rendering; it is not full virtualization (a single very long message still renders
  whole, and scrolling back through hundreds of loaded messages keeps them mounted).
- Checks: desktop `transcript-window.test.ts` (hidden count), suite **642 PASS**, typecheck and
  Biome PASS. Not in a native scenario yet.

### Save a PDF attached to a message (2026-10-30)

- PDFs in sent messages showed only their name and size. Each one that still carries its bytes now
  has Save, which writes the exact decoded bytes through the window's download flow (the window
  CSP keeps PDFs from rendering inline, as for MCP content). Images keep their full-size preview.
- Checks: desktop `attachment-bytes.test.ts` (exact base64 round trip, including NUL and 0xFF),
  suite **643 PASS**, typecheck and Biome PASS. Not in a native scenario yet.

### Tool-specific input views in activity (2026-10-30)

- Every tool's input was shown as a generic structured value. The activity view (live run, each
  turn's kept record and the Activity tab) now shows `edit` through the same `DiffPreview` the
  approval card uses (and says when every occurrence is replaced), `write` as the path with the first 40
  lines and a count of the rest, and `bash` as its command and working directory. Malformed or
  other tools keep the generic view. Approval cards are unchanged.
- Checks: desktop `tool-input-view.test.ts` (edit lines and markup, write preview count, command,
  generic fallback), suite **646 PASS**, typecheck and Biome PASS. Not in a native scenario yet.

### Native acceptance after the 2026-10-30 follow-up increments

- Rebuilt engine, Tauri release and portable (`7a89e8c757ba-f02a546a25be`) from the committed tree
  including the fallback state refresh, `provider.primary_restored`, the project-scoped fleet
  message, per-turn tool work, the bounded conversation window, activity input views and PDF
  saving. The full matrix (default plus 31 scopes, `--release --bundled`) passed **32 of 32**,
  20:09 to 20:42. Logs: `.temp_files/desktop-v2-native/full4/`.
- Native steps were then added for two of the new surfaces and passed on the same build
  (20:47 to 20:51): the approvals step checks that the finished turn shows "Worked with 1 tool
  call · exec" and opens its activity entry; the live fleet step sends "Message all runtimes",
  then reads both runtimes' mailboxes (a steering message each) and the other project's runtime
  (none). Earlier-message loading, the tool input views and PDF save are not asserted natively.

### More tool-specific input views (2026-10-30)

- The activity view now also gives `exec` one command line (arguments quoted only when needed),
  `read` its path and line range, `grep`/`glob` the pattern, path and options, and `replace` its
  pattern, replacement, files and whether it only previews (the tool's default) or writes. Other
  tools keep the generic structured view.
- Checks: `tool-input-view.test.ts` extended (read range, search options, replace preview/write,
  exec quoting), desktop suite **650 PASS**, typecheck and Biome PASS.

### Durable prompt recall (2026-10-30)

- Up-arrow recall used only this conversation's transcript, so a new conversation (or one replayed
  after a rewind) had nothing to recall. It now continues past this conversation's prompts into
  the project's prompt journal: the newest 50 original (`raw_user`) entries are read once when the
  conversation opens, de-duplicated against the transcript, up to 100 recalled prompts in all.
  Without a journal (disabled or unavailable) recall stays within the conversation. Journal reads
  stay project-owned: the first version read the journal through the conversation engine, which
  the native composer-resources step refused ("Project resource reads never go through the
  conversation engine"); it now reads through the project engine with a hidden, short-lived
  loader that is removed after one read, as the composer's file and skill pickers do.
- Checks: desktop `prompt-recall.test.ts` (order, de-duplication, blank entries, journal parsing),
  suite **652 PASS**, typecheck and Biome PASS. Native composer recall to be re-run on the next
  build.

### Content hunks of a file whose mode also changed (2026-10-30)

- A text file with a mode change (for example made executable while edited) offered no hunk or
  line staging at all. `git.hunks` now keeps per-hunk and per-line staging for it: the applied
  patch drops the `old mode`/`new mode` lines and carries the index's current mode on its `index`
  line, so content hunks never change the mode; the reply reports `modeChange`, and the desktop
  says the mode stays with the whole-file controls. Binary patches keep whole-file controls only.
- Checks: `git-hunks.test.ts` gains a real repository case that failed RED first (no hunks were
  offered): a staged edit plus `update-index --chmod=+x`, two hunks reported with the mode change,
  one unstaged; the index keeps the other hunk and mode 100755. Desktop `git-mode-change.test.ts`,
  suite **653 PASS**, typecheck and Biome PASS. On Windows the worktree layer does not report mode
  changes (`core.fileMode=false`), so the staged layer is the reachable case there.

### Native follow-up: recall, exec view and auto-continue (2026-10-30)

- Build `6226f424515a-2f17c852f615`. `default` and `composer` failed first on three things:
  the journal read through the conversation engine (fixed in the product, above); the approvals
  step looked for the exec argument as its own text node, which the new one-line exec view no
  longer renders (the step now checks the command line contains it); and the product default
  `autonomy.defaultMode: 'auto'` with YOLO now makes the desktop continue suggested next steps on
  its own after 5 s, as WebUI does, which inserted unplanned turns into the scripted session.
- The harness profile now starts conversations in manual mode (`autonomy.defaultMode: 'off'`, as
  the live fleet and MCP task fixtures already did), and the next-steps step switches to
  "Continue automatically", waits for the countdown, cancels it and checks that no provider call
  followed before switching back. `default` and `composer` then passed (21:55 to 22:07).
- Product note: with the shipped defaults a desktop conversation now auto-continues suggested
  steps without a limit (`autoProceedMaxIterations` 0) unless the user picks another mode or
  limit; this matches WebUI and the user-owned autonomy rule, and is visible in the composer's
  continuation-mode control.

### Durable recovery-operation records (2026-10-30)

- Every rewind, retry and redo started from the History & recovery view now leaves a record per
  project session (`recovery-log.ts`, shown by `RecoveryRecords.tsx`): operation, checkpoint,
  time, outcome, restored or re-applied files (the first 100 paths and the full count), file
  errors, removed journal events and the retry note. Records survive a restart and merge by id
  with another window instead of overwriting it (50 per session).
- Outcomes are only what was observed: `completed` and `partial` come from the engine's result;
  `refused` means the window found the session changed after review and never asked the engine;
  `failed` means the engine request returned no result, so what changed is unknown and is not
  guessed. A retry whose view closed before sending records that nothing was sent.
- The storage and merge logic of BTW receipts moved into `DurableSessionLog`
  (`durable-session-log.ts`), now shared by both; BTW keys, messages and behaviour are unchanged
  (its persistence tests pass unmodified).
- Checks: `recovery-log.test.ts` (results, bounds, malformed data, merge, restart and
  two-window merge, session keys); desktop suite 165 files / 659 tests; typecheck clean. The
  native recovery step now opens the records after redo and the second rewind; it runs in the
  next batched native pass.

### Kanban queue health and audit (2026-10-30)

- Each project board shows its queue health from `kanban.health`, a read that changes nothing:
  ready to start, queued, running, in review, blocked and failed, plus only the problem buckets
  the engine reported (expired assignments, leases about to lapse, waiting on dependencies,
  failed with retries left, parked after verification). Cards in a bucket open in the
  inspector. Health is read again whenever the board reloads.
- "Audit queue…" sends `kanban.supervisor.audit` only after a confirmation that says what it
  does: cards move to the state their assignment implies and, by the board's recovery mode,
  cards with an expired worker lease return to the queue (managed boards change only through
  their own transitions). The result line repeats the engine's report (status, reconciled
  cards, returned assignments, or the audit error); a reply without a result says so.
- `kanban.supervisor.status` is not used for passive display: without a hosted supervisor the
  standalone route runs the same reconcile and recovery as the audit. `kanban.run.start`
  answers "unavailable in this standalone runtime", so it is not offered.
- Checks: `kanban-health.test.ts`; desktop suite 166 files / 662 tests; typecheck clean. The
  native Kanban execution step now runs the audit and checks the reported result; it runs in
  the next batched native pass.

### Goal and SDD runs mirrored into Kanban (2026-10-30)

- Engine: the CLI-hosted WebUI mirrored Goal phases and SDD runs into project boards
  (`createKanbanRunMirror`), but the standalone engine the desktop runs passed no board-state
  callback to the Goal handler and created no mirror, so desktop runs never appeared on a board.
  `createAgentServices` now takes `broadcastToClients`; with it (and a project root) it creates
  the mirror, hands the Goal handler its `onGoalState` tap (SDD snapshots arrive through the event
  bus) and disposes the mirror with the other realtime handlers. `startWebUI` passes it a
  broadcast to the connected clients. Test: `backend-services.test.ts` (no mirror without a
  broadcast; with one, the Goal tap reaches the mirror; dispose once).
- Desktop: a mirror board says which kind of run it mirrors (and its phase) and offers "Open
  goal" / "Open SDD"; "Open goal board" on a selected goal opens the board of its running phase,
  or the run's most recently updated board, and says so when the run has no board yet. Run
  identity comes from the mirror's tags (`goal`/`sdd`, `run:<id>`, `phase:<id>`); a goal's id is
  its graph id. Test: `kanban-board-source.test.ts`.
- The SDD page's current board has "Open run board", which opens the board tagged with that
  run's id (the mirror tags SDD boards with the snapshot's `runId`), or says the run has no board
  yet (2026-10-30).
- Checks: `webui-server` 355 files / 3393 tests; desktop 167 files / 664 tests; both typechecks
  clean. A real Goal run reaching a mirror board in the desktop needs a native pass with a
  model-backed Goal run; that has not been run yet.

### SAGE memory in the context inspector (2026-10-30)

- The engine already broadcast `memory.*` kernel events as `memory.event` frames; the desktop
  ignored them. The conversation state now keeps this conversation's `memory.injector_run`
  decisions (30 newest, once per run id; frames carrying another session id are dropped) and the
  latest `memory.context_snapshot`, and clears both when the conversation is reset.
- "Context & instructions" shows "Memory in context": how many SAGE memories the latest request
  carried and how many entered or left, then each injector run newest first with its outcome
  (including runs that injected nothing or failed), the tool or trigger, the query preview,
  candidates and eligible counts, the score bar, characters added, rejected counts by gate and the
  injected memories with kind and score. Only what the engine reported is shown.
- Checks: `memory-injections.test.ts` (run parsing, session filter, duplicates, bound, context
  snapshot, reset); desktop typecheck clean. No native step yet: the fixtures do not seed SAGE
  memories, so a real injection has not been exercised in the desktop.

### Bulk folder copy: Windows EPERM on the final rename (2026-10-30)

- The diagnostics caught the next occurrence (native `default`, build `b2f637e5c411`): the dialog
  reported `EPERM: operation not permitted, rename '…\bulk-ops\.wrongstack-copy-…-0' ->
  '…\bulk-ops\tree'. No item was changed.` The earlier "does not exist" refusals were the same
  batch failing differently on its next attempt.
- Cause: `files.copy_many` copies into a hidden sibling folder and then renames it into place.
  Windows refuses to rename a folder while any file inside it is open and reports EPERM; a file
  watcher, the search indexer or antivirus reading a file that was just written is enough. A
  standalone probe confirmed it (rename with a child file open: EPERM; after closing: renamed).
- Proof: `file-batch-mutations.test.ts` "copies a folder while another process briefly holds a
  file in the copy open" (Windows only) opens one copied file from a recursive watcher for
  600 ms during a real `files.copy_many`. Before the fix it failed 3 of 3 runs with that EPERM.
- Fix: the batch renames (copy, move, delete staging and their rollbacks) retry EPERM, EACCES
  and EBUSY on Windows for up to 3 s with a short backoff, stop at once when the target now
  exists, and rename once on other platforms. The test then passed 5 of 5 runs with its file;
  `webui-server` typecheck clean.

### Native follow-up: recovery records, queue audit and bulk copy (2026-10-30)

- Builds `b2f637e5c411-225ec865bfbf` and, after the bulk copy fix, `15ad0bde69c2-8211c70eeed6`.
  `recovery` passed (26 s) including the new recovery-records check after redo and the second
  rewind. `composer` passed (203 s). `default` passed on its fifth run (516 s), with the bulk
  folder copy and the Kanban queue audit step.
- Failures on the way, in order:
  - The bulk folder copy failed with EPERM (fixed in the engine, see the entry above).
  - The second opening of "Agent model plan" after a page reload failed three times. The
    diagnostics showed the menu button missing, not disabled: the composer reconnects and
    re-renders after a reload, which closes the options menu. The step now reopens the menu
    until the action is available (45 s), and on failure prints the composer error, notice,
    running state, send state and how many plan buttons exist. This is a harness fix; whether
    the product should keep the menu open across a reconnect was not changed.
  - The queue audit reported "Audit failed: Missing or stale card reviews: <card>". This is the
    engine's real answer: the hosted supervisor in agentic mode asks the model to review active
    cards, and the fixture model writes none. The UI showed it as intended. The native step now
    requires the reported result line whatever its status, and the confirmation text says that
    an audit can ask a model to review cards and that an unfinished review is a failed audit.
- Not covered natively: the Goal/SDD mirror boards (needs a model-backed Goal run) and the SAGE
  injection inspector (fixtures seed no memories).

### Kanban board actions and card transfer (2026-10-30)

- A route audit found user-facing Kanban operations the desktop never sent: `kanban.duplicate`,
  `kanban.delete`, `kanban.board.history`, `kanban.task.copy` and `kanban.task.transfer`.
- The board header now has "Board actions":
  - "Duplicate board…" takes a title and whether to copy the cards (and the completed ones);
    copies start unassigned. It is disabled on Goal/SDD mirror boards, because the engine copies
    the board's tags and the run mirror could then adopt the copy.
  - "Board history" lists the engine's board log for this board, or for all boards including
    deleted ones, newest first (200 entries at most).
  - "Delete board…" states that the cards and activity go permanently and only a deletion record
    stays in the project history, warns when the board mirrors a run, and enables the delete only
    after the exact title is typed. The engine still refuses a live session's board.
- The task inspector can copy or move a card to another project board. The card keeps its
  column; dependencies on the source board are not carried. A move is a copy followed by a
  removal in the engine, so a failed move says the card can be on both boards.
- Checks: `kanban-board-actions.test.ts`; desktop 169 files / 670 tests; typecheck clean. The
  native project Kanban step now duplicates "Desktop roadmap" twice, reads the history, moves a
  card between the copies and deletes both copies. Native `default` on build
  `0be382dd74fc-8211c70eeed6` passed with it on the first run (581 s).

### Goal phase verification record (2026-10-30)

- The phase verification gate ran the checker, emitted `phase.verifying` / `phase.verifyFailed`
  and repaired, but the WebUI Goal run gives the orchestrator no event bus, so those events went
  nowhere and the saved graph kept only the final failure message. The gate now records every
  attempt on the phase (`metadata.verificationAttempts`: attempt, verdict, time and the last
  4,000 characters of the checker's output; 10 attempts at most; a new gate run starts a fresh
  record), so it is saved with the graph. Proof: `phase-verification-record.test.ts` failed
  before the change (no record) and passes after it; goal package 23 files / 216 tests.
- `buildGoalState` projects each phase's `verificationAttempts` and `integrationStatus`
  (`goal-state-verification.test.ts`). The desktop Goal view shows them under each phase:
  "Verification failed · 2 attempts" opens to each check with its output, and the integration
  state (merged, needs review, merge failed) when recorded (`goal-phase-verification.test.ts`).
- Goal cost budgets stay open: the engine counts tokens for Goal agents but prices none of their
  requests, so a currency limit would have nothing real to compare against.
- Not exercised natively: it needs a model-backed Goal run with verification enabled.

### Conversation notices (2026-10-31)

- A scan of the frames the engine broadcasts found 45 types the desktop never handled. Six of
  them tell the user something about the conversation that no message shows, and now appear as
  dismissible notices above the composer:
  - `run.result` with status `max_iterations` ("The run stopped at its iteration limit after N
    turns", pointing at `tools.maxIterations`);
  - `tool.loop_detected` when the engine cut the turn (a `steer` nudge shows nothing);
  - `session.damaged`;
  - `compaction.failed`;
  - `provider.model_rerouted` when the served model differs from the requested one;
  - `provider.active_blocked`, with the fallback the engine tries.
- Notices follow the conversation filter (another session's frames are dropped), keep 10 at
  most with distinct ids, and clear when the conversation is reset (`conversation-notices.test.ts`).
- `iteration.limit_reached` carries `grant`/`deny`, but no client can answer it: with automatic
  extension on, the engine grants +100 on the next tick, and with the allowance spent it waits
  0 ms. An "allow more turns" button would never win, so none is offered; changing that is an
  engine policy decision about iteration budgets.

### Code editor pairs and line moves (2026-10-31)

- Typing `(`, `[` or `{` inserts the closing bracket when the caret is before whitespace, a
  closing bracket, `,` or `;`; with a one-line selection it wraps the selection. Quotes pair the
  same way in code files only, never after a letter or digit (apostrophes), and not in Markdown,
  text and other prose files. Typing a closer that is already next to the caret steps over it,
  and Backspace between an empty pair removes both halves.
- Alt+Up / Alt+Down move the touched lines past their neighbour; Shift+Alt+Down duplicates them.
- Every edit goes through `insertText`, so Ctrl+Z undoes it like typing. IME composition and
  Ctrl/Cmd chords are left to the textarea.
- Checks: `editor-pairs.test.ts`; desktop 172 files / 680 tests; typecheck clean. The native
  `--files` step now types a call with a quoted argument, steps over the closers, removes an
  empty pair, moves a line and undoes the move. Native on build `403ff83c9466-9547b1ca283f`:
  `files` passed (89 s) and `composer` passed (208 s) with the conversation notices in place, both
  on the first run.

### Worker delegations on the usage page (2026-10-31)

- The engine broadcast `delegate.completed` for every finished worker delegation (target, task,
  status, summary, duration, turns, tool calls and, when known, an estimated USD cost); the
  desktop ignored it. The conversation state keeps them (50 newest, once per delegation id, other
  sessions' frames dropped, cleared on reset), and the usage page lists them under "Worker
  delegations" with totals. A delegation without an estimate is counted as such, never as $0.
- Worker tokens are not part of the conversation's own counters: light subagents resolve
  `TOKENS.TokenCounter`, which the runtime container binds to its own `DefaultTokenCounter`
  (`runtime/src/container.ts`), while the conversation's `Context` gets the separate instance made
  in `pre-context-services.ts`; the WebUI host overrides only `SystemPromptBuilder` in the
  container. The page now says so (follow-up, 2026-10-31).
- Checks: `delegations.test.ts`; desktop 173 files / 682 tests; typecheck clean. Not exercised
  natively (needs a delegation by a real model).

### Chronicle event to conversation history (2026-10-31)

- A Chronicle event whose scope names a session now offers "Open conversation history". It opens
  this project's history page anchored and selected on that core session id; an id the catalog
  no longer holds falls back to the first page with the existing "no longer in this catalog"
  notice. The focus applies to that visit only.
- Checks: desktop typecheck clean. Not added to the native evidence step: leaving Chronicle there
  resets its filters before the step's remaining checks; the fixture's event names a session
  (`fixture-story`) that no catalog holds, so it would only exercise the fallback.

### Goal cost budgets (2026-10-31)

- Iteration limits first: the shipped `tools.maxIterations` is 0 and the agent loop treats 0 as no
  hard limit (`agent-loop.ts`, `effectiveLimit > 0`), so with the user's unlimited settings the
  iteration-limit notice never appears; the desktop's "Iteration budget" and "Automatic
  continuation budget" fields already say that 0 means unlimited.
- Engine (`goal`): `GoalBudget.maxCostUsd` (above 0, at most $1,000,000) with
  `budgetUsage.costUsd` and `budgetUsage.unpricedResponses`. Before each task the run stops
  cleanly (resumable) when the estimate reached the limit, or when any response had no catalog
  price, because the limit could then no longer be checked; an unknown price is never counted
  as $0 (`goal-budget.test.ts`).
- Engine (`webui-server`): the Goal task meter now reports each `provider.response` with its
  provider and model. The standalone host prices it with the same catalog rates and formula as
  `stats.get` (`resolveProviderModelMetadata`, `getCostRates`, `computeUsageCost`); a model whose
  catalog entry has no `cost` is unpriced. Prices resolve asynchronously and each task start
  waits for the ones already reported (`goal-run-budget.test.ts`: stops after the estimate passes
  $0.50; stops at the first unpriced response). Like the token budget, the task that crosses the
  limit finishes. Tier- and cache-TTL-aware rates are not applied, as in `stats.get`.
- Desktop: "Cost limit (USD)" on the Goal form and on resume; the budget line shows
  "~$0.46 of $2.5 estimated" and the unpriced response count (`goal-budget-model.test.ts`).
- Checks: goal 23 files / 218 tests; desktop 173 files / 683 tests; both typechecks clean;
  `webui-server` full run 3395 passed and 2 failed (`context-modes-desktop.test.ts`,
  `sage-validity-review.test.ts`), and both passed twice when rerun alone (4/4), so they are
  treated as load-dependent and were not changed. Not exercised with a real priced model.

### Real-provider Goal acceptance in the standalone engine (2026-10-31)

- Run: `.temp_files/zai-acceptance/run.mjs` starts the desktop engine (`apps/desktop-v2/engine/main.ts`)
  in a temporary git project with the user's default profile (`zai-coding-plan`, `glm-5.3-flash`)
  and drives it over its WebSocket only (no window). The project's `typecheck` script checks a
  `math.mjs` the Goal must create; the Goal has one phase, one task, verification on and a $1
  cost limit.
- First run: PASS for completion, a mirror board tagged `goal`, `run:<graph>` and `phase:<id>`,
  a recorded verification attempt and cost counting (113,647 tokens, 24 s). The verification
  record, however, said `ok: true` with "verify skipped: node_modules not found": the verifier
  runs scripts only when dependencies are installed, and the desktop showed that as "passed".
- Fix: a verdict's `skipped` flag is now kept on the attempt (`types.ts` adds it to the
  `verifyPhase` result; `recordVerification` stores it) and the desktop shows "skipped (nothing
  to check)" instead of "passed" (`phase-verification-record.test.ts`,
  `goal-phase-verification.test.ts`). The second run recorded `skipped: true`.
- Third run, with an empty `node_modules` so the verifier runs `typecheck`: PASS, the attempt is
  `ok: true` without `skipped`, the task wrote correct `add`/`multiply`, 113,629 tokens, 25 s.
- Cost: every response was priced at $0 because the catalog entry for this coding-plan model
  carries a zero price (a model without a catalog price would have been counted as unpriced and
  stopped the cost-limited run). So the run proved the pricing path, not a non-zero estimate.
- Repair path (`run.mjs --repair`): the `typecheck` script also runs a release check under
  `node_modules/.release-check` that the task never mentions (the model ran `check.mjs` itself in
  a first attempt and fixed what it showed, so the extra requirement had to be out of its sight).
  PASS: attempt 0 failed with the release check's output, the phase repair pass added
  `subtract`, attempt 1 passed (51 s, 151,723 tokens).
- Conversation (`conversation.mjs`): a real turn produced `memory.context_snapshot` frames on
  every request and one `memory.injector_run` (`empty`, 0 candidates in the fresh project), the
  frames the desktop's "Memory in context" section reads.
- Gap found: the standalone engine registers no `delegate` tool. Asked to delegate, the model
  reported it could not find one among 106 tools and read the file itself. The tool needs the
  Director (`MultiAgentHost`, roster, subagent sessions, delegation tracker), which only the CLI
  host builds (`packages/cli/src/fleet`). Desktop "Worker delegations" therefore stays empty for
  desktop conversations until that layer is shared; the user chose to extract it.
- Not exercised with the real model: a cost limit actually reached.

### Real Docker execution of the automation workspace (2026-10-31)

- Docker Desktop server 29.9.2. Image `wrongstack-acceptance:git`: the local
  `node:22.23.4-bookworm-slim` plus `git` (the runner needs `sh` and `git` in the image,
  `.temp_files/docker-acceptance/Dockerfile`).
- `.temp_files/docker-acceptance/run.mjs` calls `runDockerWorkspace` (`@wrongstack/runtime`) on a
  temporary project with `network: 'none'`: the command read the copied host file, wrote
  `created.txt` and ran `node --version`; exit 0; the returned patch adds `created.txt`; the
  follow-up verification command exited 0; the image identity was captured; the host project's
  files were unchanged; cleanup reported `removed` and `docker ps -a` no longer listed the
  container. PASS.
- A command that prints and exits 7 is reported as exit code 7 with its output, and its container
  is removed as well.
- Not covered: environment services, preview ports, an automation job dispatched through the
  engine's automation routes with a model, and restart recovery of a running container.

### Worker delegation in the standalone engine (2026-10-31)

- The CLI's fleet layer (`MultiAgentHost`, routing, ACP/WrongForge runners, companions) moved
  into the `@wrongstack/fleet` package (`65acf7689`); the CLI imports it from there. Checked:
  fleet and CLI source typechecks clean; the fleet-related CLI selection 772 passed, 1 skipped
  (before the move: 737 passed, 1 skipped on 91 files; the difference is the moved test and a new
  gateway test).
- `installStandaloneDelegation` (`webui-server`) builds one fleet host per engine and registers
  `delegate` for the leader (worker tool lists already hide it), with one `DelegationTracker`.
  It honours `tools.disabledTools`; the engine logs "Worker delegation enabled" or why it is off.
  Installed ACP agents are offered; WrongForge workers need the CLI's in-process tool gateway and
  are not.
- Auto-wake: the engine owns one `LeaderAutoWakeController` (the CLI never boots this path; the
  ownership guard test now lists it and checks the CLI never imports it) and binds the WebUI
  auto-wake host to its conversation path (user submit, run end, sessions displayed). Stopping a
  conversation stops the workers it started; a resumed session gets back undelivered results.
- Bug found by the real run and fixed: the boot session's leader `Context` had no `agentId`
  (it read `'unknown'`), so the leader-only delivery drain skipped it. The woken turn received
  only the "[AUTO-WAKE] … Review and continue." line, no `[DELEGATION RESULT]`, and the model
  invented an answer. The context is now created as `leader` (CLI parity); the unit test fails
  without the fix and passes with it.
- Real Z.AI (`glm-5.3-flash` leader; the router sent the `verifier` worker to
  `minimax-coding-plan`), `.temp_files/zai-acceptance/with-delegate-home.mjs`. The user's own
  profile keeps `delegate` in `tools.disabledTools` (a deliberate setting, with a
  `pre-delegate-disable` backup), so the run used a throwaway `WRONGSTACK_HOME` with copies of
  the global and profile config and the vault key, `delegate` removed from the copy only; the
  copy was deleted after each run and the fixture's project daemons were stopped.
  - Blocking (`wait`): PASS. The worker ran (2 iterations, 1 tool call, 10.8 s) and the leader
    answered in the same turn.
  - Background (`--background`): PASS. The first turn ended right after delegating; the worker
    finished (14.4 s); `delegation.delivery_pending` and `delegation.auto_wake_started` reached
    the page; a new leader turn started on its own and relayed the worker's finding (`add` and
    `multiply`), which the acceptance now checks.
- Checks: `webui-server` 3,429 tests and the CLI architecture tests passed, 0 failed;
  `webui-server` typecheck clean; architecture health PASS (report regenerated).
- Not covered: the desktop UI during a real delegation (native tests are batched for the end),
  ACP workers, and several tabs delegating at once.

### Real automation run to a published pull request (2026-10-31)

- Setup: a Linux `wstack` binary built from this tree (`build-binaries.mjs --target=bun-linux-x64`)
  in the image `wrongstack-automation:acceptance` (node 22 slim, git, `wstack`); a new private
  repository `ersinkoc/wrongstack-automation-sandbox` whose `stats.mjs` has an off-by-one in
  `mean()` that `node test.mjs` catches. The job was added with the source CLI:
  `--provider zai-coding-plan --model glm-5.3-flash --credential
  ZHIPU_API_KEY=zai-coding-plan/default --yolo --verify "node test.mjs"` (the key is resolved from
  the profile at run time, never stored in the job), then `run` and `serve`.
- Defects found on the way, each fixed with a test that fails without the fix:
  - Every job with `--credential` stopped before the agent ran: after the credential home was
    written as the workspace user (a 0700 directory), a root `chown -R` failed with "Permission
    denied", because the container keeps only the CHOWN capability. The re-own was redundant
    and is gone (`docker-workspace.test.ts`).
  - No run from a Windows host could prepare a PR: `docker cp` from NTFS marks every file 0755,
    so the container's source tree (all 100755) never equalled the committed tree. The snapshot
    now sets `core.fileMode false` when the host is Windows, as Git for Windows does; reproduced
    exactly with `git mktree` before the fix (`docker-workspace.test.ts`).
  - The CLI refused its own runs when the shell spelled the project root in another case
    (`D:\...` vs the real `d:\...`): it now compares real paths like the store does; and
    `pr-publish <run> --plan <fingerprint>` never passed the fingerprint, because `--plan` is also
    a global boolean switch; the positional after the run id is now read
    (`automation-preview.test.ts`).
  - `pr-check` rejected every repository that has a commit status (here a CodeRabbit app): it
    required a `sha` on each status entry, which GitHub's combined status never has (the commit
    is at the top level). The top-level sha is now bound to the published head; the test
    fixtures use the recorded live shape (`automation-pull-request-status-sha.test.ts`).
- Separate, not a defect: the host CLI writes `.gitignore` and `.wrongstack/project.json` into a
  project the first time it runs there, and the PR source check correctly refuses an uncommitted
  tree; they were committed to the sandbox.
- Result (run `5e6e18b7`): the model fixed `mean()` (4 requests, 34 s); the container exited 0 and
  was removed; `node test.mjs` passed independently on the same image identity; source tree
  `8dcc846` equals the committed tree; `pr-prepare` left the local index, HEAD and branches
  unchanged; `pr-publish` (GitHub token from `gh auth token` in the environment only) opened draft
  PR #1 on `wrongstack/automation/5e6e18b7-...`, whose commit tree `1b4dcc2` equals the
  independently verified candidate tree and whose parent is the base commit; publishing again
  returned the same PR; `pr-check` reported the CodeRabbit status as passed.
- Found after publishing: each run's conversation checkpoint (the container's CLI home, kept on
  the host for `--continue`) held the injected provider key, encrypted, next to the vault key
  `.key` that decrypts it, plus the config history; `prune` keeps artifacts. The capture now drops
  `.key`, `config-history` and every `profiles/*/config.json*` before it lands (a continuation
  injects the credential again); a fresh real run (`aabd5370`, completed, checks passed) kept its
  session state and no credential file. The two earlier runs' copies were deleted by hand.
- Checks: runtime 37 files / 390 tests; the CLI automation and argument-parser tests 85 passed;
  runtime and CLI typechecks clean; architecture health PASS.
- Security review of that cleanup: the checkpoint is written by the agent inside the container, so
  a `profiles` entry could be a link to a host directory and the cleanup would have deleted that
  directory's `config.json` files. Links are now removed, never followed; a test with a junction
  (Windows) or symlink to a host profile failed before the fix (`docker-workspace.test.ts`).
- Not covered here: CI repair and PR update (next entry), the desktop `AutomationPublication`
  flow over the engine, and restart while a run is active.

### Real CI repair updating the published pull request (2026-10-31)

- Setup: PR #1 from the entry above. A failing commit status `ci/stats-edge-cases` ("mean([]) must
  throw RangeError('mean of an empty list'); it returns NaN") was posted on its head `cd85c517`
  through the GitHub statuses API, as an external CI would; the base branch was not touched, since
  a repair requires an unchanged base.
- `pr-check` reported `failed` with that status and its description as details; `pr-follow-up
  <run> --ci <fingerprint>` queued run `4df2d009` continuing `5e6e18b7` (same subject, previous
  conversation, `--continue`). Asking again returned the same follow-up run.
- The repair run (Z.AI in Docker, 55 s) added the empty-list check on top of the earlier fix; the
  frozen check `node test.mjs` passed independently; new tree `9a63d18`; its conversation
  checkpoint holds no key, vault key or profile config.
- `pr-prepare` produced a plan that targets PR #1 and its head `cd85c517` on the original branch;
  `pr-publish` uploaded commit `c158f64` (tree `9a63d18`, parent `cd85c517`) and moved the branch
  with GitHub's expected-head update. The PR's head became `c158f64`; it stayed a draft.
- Defect found: the first publish still failed with "PR identity, draft state or head differs":
  GitHub's PR view reported the previous head right after the ref moved. Retrying the same plan
  recovered the receipt from the recorded publication commit without a second commit. Publish now
  re-reads the PR for up to about ten seconds while it still shows the previous head; any other
  head is refused at once (`automation-pull-request.test.ts`, scenario `lagging-pr-head`, which
  failed with the live message before the fix). Commit `367a98c49`.
- `pr-check` on the repair run: the new head `c158f64` has the CodeRabbit check, passed. The
  failing status was posted by hand on the old head only; no CI ran the edge case on the new head,
  so "passed" here means the hosted checks that exist, not an external verification of the repair.
- Checks: runtime 37 files / 392 tests, typecheck clean; architecture report regenerated from a
  clean copy of the commit (an earlier regeneration had absorbed another session's untracked
  test files).
- Not covered: the desktop `AutomationPublication` flow over the engine (next entry), a CI
  provider that runs real jobs (GitHub Actions) on the sandbox, and restart while a run is active.

### Desktop publication flow over the engine (2026-10-31)

- Setup: the standalone engine (`apps/desktop-v2/engine/main.ts`) started in the sandbox clone
  with a throwaway `WRONGSTACK_HOME` (copies of the global and default-profile config and the
  vault key; deleted afterwards, as were the project daemons it started) and `GH_TOKEN` in its
  environment only. Requests used exactly what the native bridge sends for
  `AutomationPublication.tsx`: `x-ws-token` and the `sessionId` of the engine's own session.
- Through `/api/automation/*`: the job was created (`POST jobs`, the engine bound it to the
  session's project), a run was queued (`POST jobs/<id>/run` with an idempotency key), and the CLI
  worker (`automation serve --data-dir <home>/automation`) executed it in Docker with the profile
  credential: completed, `node test.mjs` passed independently, tree `1b4dcc2`. Then `GET pr`,
  `POST pr/prepare` (0.4 s), `POST pr/publish` (0.8 s) opened draft PR #2 on its own branch with
  commit `1d7535d`; publishing again returned the identical receipt; `POST pr/check` (1.5 s)
  returned `unknown` with no checks yet, which is the correct state before any hosted check
  reports.
- Found: the bridge abandons every request after 30 s, while these operations run under a
  two-minute GitHub deadline (and publication now waits for the PR view, entry above). They now
  keep 150 s; the per-route deadlines are one tested function (`http_bridge.rs`,
  `keeps_server_deadlines_longer_than_the_default_timeout`; Rust bridge tests 6/6, `cargo fmt`
  clean; clippy is not installed here). Commit `fc9af5e27`.
- Not covered: clicking through `AutomationPublication.tsx` in the native window (native tests
  are batched at the end), restart while a run is active (next entry), and a sandbox CI that runs
  real jobs.

### Worker killed during an active run (2026-10-31)

- Setup: the credentialed sandbox job; `automation serve` started, and once its container was up
  (about 10 s into the agent run) the whole worker process tree was killed with `taskkill /F /T`
  (no shutdown path). A second worker was started on the same state directory.
- Observed: the run stayed `running` under the dead worker's id while its container kept running;
  when the 60-second lease expired, the new worker confirmed the old process was gone, matched the
  container's owner label to the run's lease, stopped it and marked the run `interrupted`. No
  duplicate dispatch happened.
- Defect found: the stopped container was kept "for recovery" with no expiry. `docker inspect`
  showed the provider key in plain text in its configuration (`--env ZHIPU_API_KEY` stores the
  value), and its home held the encrypted key with the vault key beside it (checked without
  printing values). The same retention applied to timeouts, cancellations and failed patch
  exports, and to environment services with their own credential variables. A workspace that
  received a forwarded variable or provider config is now removed instead of kept, both on its own
  cleanup and in crash recovery; such services are removed even when the workspace is kept;
  partial work is still kept when no credential reached the container. Tests fail without the fix
  (`automation-crash-recovery.test.ts`, `docker-workspace.test.ts`,
  `docker-environment.test.ts`). Commit `28de7b0b5`.
- Repeated for real after the fix: the new worker removed the container at lease expiry and
  recorded "The Docker workspace held a credential and was removed"; no container remained. The
  container from the first attempt was removed by hand.
- Boundary: while a run is active, its forwarded values are in the container configuration, so
  anyone with access to this machine's Docker daemon can read them; that is the same trust as
  the host account that stores the profile key.
- Checks: runtime 38 files / 397 tests, typecheck clean, architecture health PASS.

### Repair loop against real GitHub Actions (2026-10-31)

- Setup: the sandbox's `main` gained `.github/workflows/ci.yml` (commit `72434cc`) with two jobs:
  `node test.mjs`, and "mean of an empty list throws RangeError", whose failing step is named
  "mean([]) must throw RangeError('mean of an empty list')". Both failed on `main`, as the bug is
  there. The job prompt still asks only to make `node test.mjs` pass.
- Run `796778b2` fixed the off-by-one only; draft PR #3 (head `98684ee`). Actions ran on the PR:
  `node test.mjs` passed, the edge-case job failed; `pr-check` reported `failed` from those real
  check runs.
- First repair (`a2e02d1c`, from `pr-follow-up`): the agent added an empty-list `RangeError` with
  its own message. The update of PR #3 (`7b8aa5f`) published on the first attempt (7 s, the
  lagging-head wait included) and Actions failed again: the agent had only the job name. A
  GitHub Actions check run carries no output summary or text (`details` was empty).
- Change: for a failing `github-actions` check without output, `pr-check` reads that job, only
  when it names the published head, and its failure annotations, and records the failed step
  names and those messages in the bounded, untrusted details (`automation-pull-request.test.ts`,
  recorded live shape; failed before the change). Commit `e37898b02`.
- Second repair (`2f44cce8`): the feedback named "Failed step: mean([]) must throw
  RangeError('mean of an empty list')"; the agent used that exact message; the PR #3 update
  `b2a36af` passed both Actions jobs and CodeRabbit, and `pr-check` reported `passed`.
- Checks: runtime 38 files / 398 tests, typecheck clean, architecture health PASS.
- Not covered: job logs (the logs API answers with a redirect to another origin, which the
  GitHub client refuses by design), and check suites from other CI apps without output text.

### Environment services, health, caches and ports in a real run (2026-10-31)

- Profile (`--environment-file`, the `wrongstack.environment` document): workspace image
  `wrongstack-automation:acceptance`, service `redis` (`redis:7-alpine`, health `redis-cli
  ping`), cache `npm` at `/home/node/.cache/npm`, preview port 3000, and a setup command that
  sends PING to `redis:6379`. Job: write `redis-check.mjs` that SETs and GETs a key over
  `node:net`; independent check `node redis-check.mjs`.
- Run `909842ce`: the run's own network and a service container were created; the service passed
  its health check; setup printed `+PONG`; the preview port was bound to `127.0.0.1` only
  (`127.0.0.1:65011->3000`); the agent's script returned `ok`; the independent check passed in
  the verification phase with its own environment. Afterwards the workspace, service and network
  were removed (receipt `removed`, service and workspace image identities recorded); the
  persistent cache volume stayed, as designed.
- Worker killed during the same job: the credentialed workspace was removed at lease expiry, but
  the stopped Redis container and the run's network stayed with nothing left to clean them.
  Recovery now removes the services and the owned network when the workspace is gone, and keeps
  them beside a kept workspace (`automation-crash-recovery.test.ts`, which failed before the
  fix). Commit `18645ba03`. Repeated for real: no container or network remained. The first
  attempt's leftovers were removed by hand.
- Checks: runtime 38 files / 400 tests, typecheck clean, architecture health PASS.


### Model fallback in CLI-hosted WebUI tabs (2026-10-31)

- Every tab of the CLI-hosted WebUI after the first ran on an agent without a `fallback-model`
  extension (the CLI registers one on its leader only), so a configured `fallbackModels` chain
  never engaged there. Each tab agent now gets its own instance at creation, as in the standalone
  engine, through the shared `installConversationFallback`.
- Test with real Agent, Context, EventBus, registries and `createEmbeddedSessionAgents` (fake
  providers): a second tab hops through the gate to the backup on a retryable primary failure,
  and two tabs fail over independently; it failed before the change
  (`embedded-session-agents-fallback.test.ts`). CLI `tests/webui-server` and the related engine
  tests 148/148; CLI and engine typechecks clean; architecture health PASS. Commit `2a289e482`.
- Still open: a hop in such a tab does not refresh that tab's compaction ceiling (the updater is
  process-wide and serves the leader), and acceptance with a real failing provider.

### Each tab's own context window after a switch or hop (2026-10-31)

- Defect: the standalone engine's context-window updater is built around the leader's context.
  A model switch in any other tab wrote that tab's window into the leader's meta, the shared
  compactor and a `ctx.max_context` event under the leader's session, while the tab kept the
  window it copied from the leader when it was created. Compaction reads a context's own
  `effectiveMaxContext` first, so a tab moved from a 1M to a 200k model kept compacting against
  1M, and the leader against 200k. The CLI-hosted WebUI already handled explicit switches per
  tab, but a fallback hop in a tab left the copied window.
- Change: the updater takes the conversation it resolves for; only the leader's resolution
  touches the process-wide consumers; switches pass the switching conversation, and fallback
  hops pass their tab (standalone) or write the hop model's window into the tab (CLI-hosted).
- Tests that failed before the change: `max-context-updater-tab-target.test.ts` and the hop case
  in `embedded-session-agents-fallback.test.ts`; `routes-composition-coverage.test.ts` now
  requires the switching conversation to be passed. Engine suite 3412 tests: all pass except
  `project-history-search`, which timed out under full-suite load (65 s) and passes alone (5/5);
  CLI `tests/webui-server` 140/140; engine and CLI typechecks clean; architecture health PASS.
  Commit `15217f0b1`.
- Still open: native acceptance with a real failing provider.

### Real provider failure through the engine's fallback gate (2026-10-31)

- Setup (`.temp_files/zai-acceptance/fallback.mjs`): the standalone engine with a throwaway
  `WRONGSTACK_HOME`. Only its copied profile was changed: the conversation's provider is an
  OpenAI-compatible entry at `http://127.0.0.1:9/v1` (a closed port: a real connection error)
  and `fallbackModels` is `zai-coding-plan/glm-5.3-flash`. The script answered the gate as
  `FallbackPicker.tsx` does (`model.fallback_choice` with the first candidate).
- Observed: four `provider.retry` attempts against the dead primary, then
  `provider.fallback_pending` for this session (from `dead-primary/dead-model`, candidate the Z.AI
  model, 7-second countdown), the choice, `provider.fallback` with `providerSwitched: true`,
  `ctx.max_context` for the fallback model under the same session, and `run.result` `done` in one
  iteration with the answer `fallback-ok`. 57 seconds end to end; the temp home, project and its
  daemons were removed.
- Not covered: the picker clicked in the native window (native tests are batched at the end), and
  a provider that fails mid-stream rather than on connect.

### Session reasoning effort on the real Z.AI wire (2026-10-31)

- Setup (`.temp_files/zai-acceptance/effort.mjs`): the standalone engine on a throwaway
  `WRONGSTACK_HOME` whose copied profile points `zai-coding-plan` at a local proxy in front of
  `https://api.z.ai`. The proxy forwards unchanged and records only each request body's reasoning
  fields, message roles and counts, plus the reasoning tokens the model reports (no headers or
  credentials). Before each turn the effort was set exactly as `SessionModelControls.tsx` does
  (`prefs.update {reasoningEffort}`, then `prefs.get` to confirm it).
- The engine offered the catalog levels `low`, `high`, `max` for `glm-5.3-flash`
  (`effortSupported: true`). Every conversation request carried `thinking: {type: enabled}` and
  the chosen `reasoning_effort` (`low`, `high`, `max`); Z.AI answered 200 to each and reported
  0 reasoning tokens at `low` against 105–216 at `high`/`max` for the same one-word task.
- `auto` follows the project setting, and a session pick is also saved as the default a new tab
  starts from (`prefs-handlers.ts`), so `auto` sent the last pick: `max` after `low, high, max`,
  and `low` in a separate `low, auto` run.
- Observed, not changed: the background memory consolidator's request (its own system prompt, no
  tools) runs at the default `max` whatever the session effort (76–148 reasoning tokens per turn
  here); it is an auxiliary call, not the conversation.
- Not covered: other providers' vocabularies against real endpoints (only Z.AI was available),
  and a leader's own effort override (`leader.effort_changed`) followed by a reset.

### Leader's own effort override in the engine (2026-10-31)

- Gap: the standalone engine applied a leader's effort override in the request pipeline,
  restored it on resume, forwarded `leader.effort_changed` and the desktop displayed it, but the
  engine never registered `leader_effort_set`. It is now registered after the canonical tools
  (CLI parity), honouring `tools.disabledTools`, not exposed directly (as in the CLI).
  Tests: `leader-effort-tool.test.ts` (real tool and override helpers: set, reset, event,
  journal, disabled) and `backend-services.test.ts` (registration; failed before the change).
  Commit `157f5c771`.
- Real Z.AI through the engine (`effort.mjs leader`, same recording proxy): session effort `max`.
  The leader found the tool through discovery and set `low` ("acceptance check");
  `leader.effort_changed` arrived for the session, and every following conversation request
  carried `reasoning_effort: low`, including the next turn's. After `reset` the event arrived
  with no effort and requests carried `max` again.
- Still missing in the engine: the other management tools the CLI registers with it
  (`favorite_manage`, fallback chain/profile management, `agent_model_assign`,
  `provider_manage`, `provider_key_set`, `leader_model_set`, `model_tier_set`,
  `system_config_view`).

### Leader management tools in the engine (2026-10-31)

- Gap: the engine registered none of the CLI leader's provider/model/fallback management tools
  (`leader_model_set`, `leader_tier_set`, `provider_manage`, `provider_key_set`,
  `favorite_manage`, `fallback_chain_manage`, `fallback_profile_manage`,
  `agent_model_assign`, `system_config_view`). They are now registered after the routes
  (`management-tools.ts`, wired in `start-webui-wiring.ts`), honouring `tools.disabledTools`.
  Writes use the engine's serialized, encryption-preserving config writer and apply to the live
  config at once. The live switch receives the calling conversation's tool context, so the
  leader switches its own tab through the `model.switch` path; the CLI ignores the argument.
- Tests: `management-tools.test.ts` (real tools: registration, switch of the calling tab then
  persist and apply, no change when the switch fails, live apply of a favorites write, disabled
  tools), `start-webui-wiring.test.ts` (registration with the per-tab switch; failed before),
  tools `fallback-manage-tools.test.ts` (context passed). Tools 5498 tests and engine 3420 tests
  pass apart from two timing failures under full-suite load that pass alone
  (`codebase-go-py-toolchain-parsers` 8/8; earlier `project-history-search` 5/5). Commit
  `55a756d2c`.
- Real Z.AI (`effort.mjs model`): on `glm-5.3-flash` the leader called `leader_model_set`
  (`zai-coding-plan/glm-5.3`); the next request of the same turn went to `glm-5.3`,
  `session.start` announced it for that session, the next turn stayed on it and the temp profile
  recorded `zai-coding-plan/glm-5.3`.
- Not covered: `leader_tier_set`'s economic and dwell guards, which the CLI feeds from
  `ctx.pct` and turn counts (the engine omits those optional inputs, so only the structural
  checks apply), and interactive key entry for `provider_key_set` (the engine has no stdin).

### Calm shell and plain screens: clean release acceptance (2026-10-31)

- UI commits `0a37f2320` (shell: icon rail, four pinned project views and a tools launcher, one
  header row), `ac9c6b78a` (conversation screen), `fe29dfd70` (project tool headings),
  `f8fe73f7f` (grouped settings, delays in seconds), `cecdb731e` (one frame for project tools,
  folded goal limits), `03fd39be8` (session cards and project overview).
- Build: committed tree `03fd39be8` exported with `git archive` to a separate folder, then
  `bun install --frozen-lockfile`, `bun run build` and `build:native -- --no-bundle`. Portable
  identity `d90377952f4d-2ccb47f2a8dc`.
- Command: `bun apps/desktop-v2/tests/native-smoke.mjs --release --bundled [--scope]` for the
  default suite and the 31 scope flags of the 2026-10-30 pass. First run: 29 of 32. The three
  failures were stale test expectations, fixed in the test files only:
  - `recovery` and `usage` waited for the old dotted panel headings;
  - `default` assumed a light window before its dark capture, and waited for the removed
    project heading on Project Beta;
  - `usage` expected one provider answer per prompt. Since `f49a35d7b` the desktop conversation
    is the leader, so a reply without `<nextsteps>` or `<nextsteps-complete/>` gets the priced
    next-steps side request; the usage fixture now answers with `<nextsteps-complete/>`.
  After the fixes `default`, `recovery` and `usage` pass: 32 of 32 on the clean release build.
- The engine-acknowledgement timeouts (15 s) seen twice in long debug-mode default runs did not
  occur on the clean release build. The debug engine runs from the working tree, which held
  another session's uncommitted core changes at the time, so that combination is unattributed.
- Debug-mode fixtures fixed on the way: the clarify and background-process fixtures (`ff43fe662`)
  and the roster edge count (waits for React Flow to draw).

### Leader tier guards per conversation in the engine (2026-10-31)

- Gap: the engine's `leader_tier_set` had no context size, turn count or prices, so every switch
  was judged on the structural checks alone (ceiling, mode). It now keeps one state per
  conversation fed by the engine's events (`ctx.pct` tokens; `iteration.started` with
  `index === 0` for turns), prices both models from the catalog (`catalogProviderIdFor`), and
  prices the switch from the calling conversation's own model instead of the profile default.
  A conversation's dwell window starts at its own switch, so its first switch is not held back,
  as the tool's contract states. (The CLI counted the dwell from session start, so its first
  switch waited `dwellTurns` turns; it now starts at the first switch too, see the next entry.)
- The tier tool's per-conversation inputs receive the caller's context (optional; the CLI is
  unchanged) and a `getCurrentModel` input names the model the economic guard prices from.
- Tests: `management-tools.test.ts` — dwell held per conversation after its own switch and not
  for a neighbour; a downgrade refused when that conversation's context exceeds the target
  window's fill cap while another conversation passes; prices read for the conversation's model,
  not the profile default. All three fail against the previous engine code and pass now. Tools
  5515 tests pass. The engine suite's one failure was the error-message parity check against the
  earlier `55a756d2c`; the switch error now goes through `toErrorMessage`, and the check passes.
  Commit `963137eb2`.
- Not covered: a real-model tier switch through the desktop (needs a tiered profile). The
  `propose`-mode surface followed in `ba4f9ae8f` / `10624c13b` (next entry).

### Proposed leader tiers reach the conversation (2026-10-31)

- Gap: in `propose` mode (the default) `leader_tier_set` hands its verdict to the host and
  changes nothing, but no surface listened (CLI, WebUI and desktop alike), so a proposal lived
  only in the tool result. The engine now broadcasts `model.tier_proposed` (new server message
  type) tagged with the proposing conversation (`ba4f9ae8f`).
- Desktop: a notice above the composer names the tier, its model, the leader's reason and the
  projected saving, with **Switch to <tier>**, which switches this conversation through the
  existing `model.switch` request and closes on `model.switch_result`; dismissing keeps the
  model. Notices can carry one engine action (`10624c13b`). WebUI: the conversation gets a
  message saying the model was not changed, plus a toast; its model picker applies it.
- Tests: engine `management-tools.test.ts` (a propose verdict reaches the calling conversation
  and no switch happens), desktop `conversation-notices.test.ts` (the notice and its action; an
  incomplete proposal shows nothing), WebUI `ws-handlers-session-provider.test.ts` (handler
  registered, message and toast), `protocol-contract.test.ts` (317 server types),
  `ws-twoway-completeness.test.ts` (the new type has a client handler). Desktop 684 tests, WebUI
  hook tests 1197, webui-protocol 261 pass; typecheck clean for tools, webui-server, webui, cli
  and the desktop.
- Limits: the native click-through is not exercised. (Accepting through `model.switch` now
  counts for the active tier and the dwell window; see the next entry.)

### Tier state follows switches made outside the tool (2026-10-31)

- Gap: a proposal accepted through `model.switch` (or any model picker switch) left the engine's
  tier state untouched: `leader_tier_set show` reported no active tier and the dwell window did
  not start. Without a new request type (the provider route file carried another session's
  uncommitted work), the engine now derives the active tier from the model the conversation runs
  (the tier whose resolved provider/model matches), and a model that changed since the previous
  turn start counts as a switch for the dwell window.
- Test: `management-tools.test.ts` — after a switch outside the tool, `show` names the tier it
  landed on, an immediate tier change is refused by the dwell guard and allowed one turn later;
  fails against the previous engine code. Engine suite 3427 of 3428 with the known
  `project-history-search` load timeout, which passes alone (5/5).

### Native acceptance: a proposed leader tier, accepted from the conversation (2026-10-31)

- Scenario `native-tier-proposal.mjs`, run inside the `--usage` scope (debug build): a profile
  with `modelTiers` (budget = `alternate-refiner`, premium = the fixture model) in `propose`
  mode. The fixture leader calls the real `leader_tier_set` for `budget`; the tool answers
  "Proposed … NOT been changed" and the saved selection stays on the premium model. The notice
  "WrongStack proposes the budget tier: desktop-local/alternate-refiner." appears above the
  composer; **Switch to budget** closes it, the composer shows `alternate-refiner` and the saved
  selection follows. Result `PASS` (scope `session-usage`); screenshots
  `native-tier-proposal.png` and `native-tier-proposal-accepted.png`.
- The first run failed usefully: the usage scenario had left `alternate-refiner` selected, so the
  engine recognised the conversation as already on `budget` and refused the same-tier switch.
  The scenario now starts the profile on the premium model.

### A Kanban board launched as a Goal or SDD run (2026-10-31)

- Gap: the standalone engine answered `kanban.run.start` with "unavailable in this standalone
  runtime" and the desktop had no control for it. The CLI's implementation moved into
  webui-server (`createKanbanRunStart`), used by both hosts: the board is exported to a task graph
  that keeps its task ids, a Goal run binds back to the same board through the run mirror, and an
  SDD run uses the worker factory (the engine has one). The engine's run mirror is now part of its
  services and route deps (`c81d1c8c9`).
- Desktop: the board menu has **Run board…** (disabled for a mirror board or a board without
  cards), a confirmation naming the card count and token cost, Goal or SDD, and for Goal whether
  to continue through the phases without asking. A started run is noted on the board
  (`635f05e1b`).
- Tests: `kanban-run-start.test.ts` with real boards on disk — a Goal run carries the board's
  title and every card as a task template and binds to the board; a missing board, an empty
  board, a missing engine choice and an SDD run without worker agents are refused. Engine suite
  3430/3430, CLI WebUI-host tests 140/140, desktop typecheck and unit tests pass.
- Native (`--goals`, debug build): a new board with one card, **Run board…** → Goal → **Start
  run**; the note "A Goal run started from this board." appears and the board shows "Mirrors a
  Goal run" with **Open goal**. Result `PASS`; screenshots `native-kanban-run-dialog.png`,
  `native-kanban-run.png`.
- Not covered: an SDD run launched from the desktop board (needs real worker execution), and the
  mirror note still shows the raw phase id.

### Goal cost budgets price each response at its context price tier (2026-10-31)

- Gap: Goal cost budgets priced every task response at the model's base catalog rates, so a
  request over a context price tier (for example over 200k tokens) was under-priced and a USD
  budget could be overrun. `getCostRates(model, contextTokens)` now picks the largest
  `cost.tiers[]` context threshold the request is over (or the legacy `context_over_200k`
  schedule as a 200k tier; a bare number is its input rate), with base rates for the fields the
  tier does not list. The Goal pricer passes the response's request context (input plus cached
  tokens). Aggregate usage (`stats.get`, worker totals) does not pass it: a sum of small requests
  never crosses a tier, and those estimates stay on base rates.
- Tests: `usage-cost.test.ts` — base rates at or under the threshold and without a size; the
  largest tier over; unlisted fields from the base; legacy object and number schedules. Two of the
  three fail against the previous pricing. Related engine tests (goal, usage, introspection,
  backend) 159/159; typecheck clean.
- Not covered: cache TTL pricing (`cache_write_5m` / `cache_write_1h`), which needs the request's
  cache TTL from the provider.

### Conversation estimate with its workers (2026-10-31)

- The Usage & cost estimate card adds "With worker delegations: $X" when the conversation has an
  estimate and at least one finished worker has the engine's cost estimate; workers without an
  estimate are counted and named as not included, never as free (`withWorkerEstimates` in
  `delegations.ts`). Worker tokens stay out of the conversation's counters, as before.
- Tests: `delegations.test.ts` (sum of the priced workers with the unpriced counted apart; no
  total without a conversation estimate or any priced worker). Desktop 687 tests pass; typecheck
  clean. Not exercised natively (the usage fixture has no worker delegations).

### CLI tier dwell starts at the first switch (2026-10-31)

- The CLI's `leader_tier_set` counted the dwell window from session start, so the leader's first
  tier switch waited `dwellTurns` (default 6) turns, against the tool's contract ("a host that
  does not track switches must not be permanently blocked"). The count is now unknown until the
  first switch, as in the engine. Test: `management-tools-wiring.test.ts` (no count before a
  switch, 0 right after, 1 a turn later; fails against the previous wiring).

### SDD run worker model from the catalog (2026-10-31)

- The SDD run options (task graph and specification runs) add **Worker model**: the project
  engine's default, or one of the profile's saved providers and that provider's catalog models
  (`providers.saved`, `provider.models`). The run request carries `provider` and `model` only as a
  pair, which the engine's `parseRunOpts` reads as the run's default provider and model. The
  options moved to `SddRunOptions.tsx` (`ProjectSdd.tsx` 779 → 745 lines).
- Tests: `sdd-run-options.test.ts` (provider and model sent together or not at all; the choice is
  offered only when the profile can be read, defaulting to the project engine, and a saved model
  stays selectable before the catalog answers). Desktop 689 tests; typecheck clean. Not exercised
  natively: the SDD native scope does not start a run from the window.

### Release-build native matrix (2026-11-01/02)

- Build: `build:engine`, `tauri build --no-bundle` and portable staging. First pass on
  `da5e707baab9-f8ddb53dd698`: the default suite and all 35 scope flags (the 31 of 2026-10-30
  plus `companion`, `surfaces`, `multi`, `perf`). **33 of 36 exit 0.** Logs:
  `.temp_files/desktop-v2-native/final-1101/`.
- The three failures, and the defects behind them, each fixed with a test written RED first
  where the defect was in product code:
  - `multi`: a window's conversation ran a tool without asking although YOLO had just been
    switched off. `prefs.update` saved the settings to disk before applying `yolo: false`, so a
    prompt that arrived during the save still ran under YOLO. Switching YOLO or YOLO+ off now
    applies before anything in the handler awaits; switching them on still waits for the save
    (`prefs-handlers.ts`, `prefs-handlers.test.ts`).
  - `companion`: the user's own `git commit` failed with "index.lock: File exists" while the
    engine's background `git status` refreshed the index. Every isolated read git now runs with
    `GIT_OPTIONAL_LOCKS=0`, so it never takes the index lock (`primitives/git-isolation.ts`,
    `git-isolation.test.ts`: a status under the environment leaves the index bytes unchanged,
    a plain status rewrites them). The scope also sent profile calls past the companion's
    services host; the composer step now uses the same routing as every other step.
  - `default`: the file manager's `files.tree` was not acknowledged within 15 s after the bulk
    copy steps. Not reproduced in the later runs and not explained: the engine logs show no
    error, the engine's WS rate limit (600 frames/min) was measured at no more than 200 per
    minute in this suite, and its event journal reads lines of any size. The harness now keeps
    the project and profile service journals with `WRONGSTACK_DESKTOP_TEST_KEEP_TRANSCRIPTS=1`
    (and always on failure), so a recurrence carries the engine's replies.
- Defects found while rerunning, fixed:
  - A pending form question unmounted the composer, which closed an open refinement review
    and lost the composer's local state; the composer is now hidden, not unmounted, while a
    form waits (`EngineWorkspace.tsx`, `chat.css`).
  - Picking a project in Find anything (Ctrl+K) opened Mission control instead of the project;
    it now opens the project's page, like the sidebar (`WorkspaceDialogs.tsx`).
  - The code atlas stayed empty when it loaded during a background index refresh (the engine
    answers 503 then). Graph reads retry a 503 1, 2, 4, 8 and 16 s apart
    (`retryWhileUnavailable` in `engine-http.ts`, `engine-http-retry.test.ts`).
  - `sync-brand.ts` read a CSS comment inside a token block as part of the next token, which
    broke the frontend build; comments are stripped first.
- Harness: the approvals step clicked "Jump to latest" after the button had already gone.
- Reruns on the final build `e377df1e3828-3abed0419677`: `multi` twice, `companion`, `atlas`
  and `default` exit 0. A later `default` rerun ended at shell boot after the machine slept
  for seven hours; it is not counted.
- Package checks: desktop 711 tests, primitives `git-isolation` 11, webui-server prefs 33;
  typecheck clean for desktop, primitives and webui-server; Biome clean on changed files.
- Full matrix again on the final build `e377df1e3828-3abed0419677` (2026-11-02, 09:24 to 10:18,
  logs `.temp_files/desktop-v2-native/final-1102e/`): **35 of 36 exit 0**. `default` failed at
  "Interrupted refinement runs again": after "Refine again" the review dialog closed through its
  own close path (the pending review was cleared, which only Escape, a backdrop click or a
  button does) before the refiner answered. The same step passed in that run's `composer` scope
  and in the previous `default` run on the same build; the trigger is not explained.

### Replies behind a journal replay (2026-11-02)

- Root cause of the unexplained `files.tree` "did not acknowledge" failures: every window or
  panel that opens a project replays that project's event journal from its start (200 events or
  256 KB per read), and its first request's 15 s timeout ran from the moment it was sent. The
  project journal of a long session grows to several MB (1.7 to 7 MB in the matrix runs), so
  the reply was in the journal (the kept journal holds both `files.tree` replies) but the window
  had not read that far yet. A request's own timeout now starts once the replay has caught up;
  until then a 120 s cap applies (`EngineOperations.replaying/caughtUp`, `useEngine.ts`,
  `engine-operations.test.ts`).
- Hunk review refused with "Git could not safely open this repository" on a busy machine: the
  config listing that precedes every review command had a 3 s budget while the command itself
  has 10 s. Both use 10 s now (`git-hunks.ts`). Load-dependent; no deterministic test.
- Harness: the next-steps countdown check counted every provider call after the cancel; a late
  background side request (a next-steps retry) made it fail. It now checks that the cancelled
  suggestion itself was never sent.
- Each component that read a project (`useProjectEngine`) replayed the journal on its own, so a
  project window replayed it several times. Every view of one backend now shares one journal
  reader, its state and its acknowledgements (`engine-stream.ts`); a view that opens later starts
  from the state already read, idle polls no longer re-render, and the reader stops with its
  last view. A quick unsubscribe and resubscribe keeps a single reader
  (`engine-stream.test.ts`, red without the run guard: 20 reads instead of at most 11).
  Release build `276a44e8e229-a92ae4ec54ce` (2026-11-02 14:49, still under the same unrelated
  load, logs `.temp_files/desktop-v2-native/final-1102g/`): `files`, `atlas`, `history`, `multi`
  and `surfaces` exit 0, with `files` 184 s to 98 s, `multi` 197 s to 106 s and `history` 295 s
  to 207 s against the previous run.
- Full matrix on that build `276a44e8e229-a92ae4ec54ce` (2026-11-02 14:49 to 15:59, still under
  the same unrelated load; logs `final-1102g`, `final-1102h`, `final-1102i`): **36 of 36 exit 0**,
  including `default`, `companion`, `composer` and `perf`, which had failed under load before,
  and the "Refine again" step whose intermittent close is still not explained.
- Full matrix on `34c8e7dd2f02-a92ae4ec54ce` (2026-11-02 11:23 to 12:23) ran while the machine
  was saturated by unrelated work (CPU at 96 %, 78 Node processes from other tools). Every step
  of 33 scopes passed; `surfaces`, `multi` and `perf` passed all their steps and then timed out
  in the harness's final process cleanup. `default`, `companion` and `composer` failed in the
  composer path (engine connection lost, a held run not finishing in time, a 16 s download
  through WebView2). These are recorded as unproven under load, not as passes.

### Chat: every tool call, the context window and switching conversations (2026-11-03)

Owner report: switching to a session looked like the conversation started over from its first
message, the chat showed few figures compared with the WebUI (no context bar), and only the last
few tool calls of a turn stayed visible.

- Tool calls: a turn's tools were taken from the Activity view's last 200 frames, and every
  thinking delta and progress line was one frame, so a long turn kept only its last few tools.
  The running turn now has its own timeline (`run-timeline.ts`) that merges streamed thinking and
  tool text into the frame they extend; a finished turn keeps every tool call with its answer, and
  the live group stays open while the turn runs (`LiveRunActivity`). The Activity view keeps 400
  merged frames. Test: 150 tool calls with 20 thinking deltas and 30 progress lines each keep all
  150 (`turn-tools.test.ts`).
- Switching: the journal reader of a conversation was dropped with its last view, so going back
  replayed the journal from its start and drew the messages one by one. A closed view's reader now
  keeps its state and journal position (the eight most recently closed are kept), and a
  conversation read for the first time shows "Loading this conversation…" until the reader reaches
  the end of the journal (`engine-stream.ts`, `synced`; `engine-stream.test.ts`). Detaching a tab
  never stopped the session; Stop session does.
- Context: a status bar under the chat shows the latest request's window use (warn from 60 %,
  critical from 85 %), the share served from the provider's cache, a lowered provider limit, the
  running iteration and session totals. It is folded from `ctx.pct`, `ctx.max_context`,
  `token.threshold`, `provider.response` and `context.compacted` in event order
  (`context-usage.ts`); a worker's own requests are not counted. The meter opens the context panel
  (breakdown, compact, repair, clear) with the reported figures on top. Each answer shows its
  iterations, prompt and output tokens and cache share (`turnStats`).
- Checks: desktop 720 tests, typecheck and Biome clean; portable `7a3017e1ce23-fbbeb443a074`
  built. Not yet exercised in the native harness.

### SAGE memory is the WebUI's own surface (2026-11-03)

Owner decision: the desktop renders the WebUI's project surfaces instead of keeping its own
copies, starting with SAGE memory.

- `packages/project-surfaces` holds the WebUI SAGE page (library and relationship graph, review
  queue, health, audience and vector lenses), the UI primitives it uses (button, dialog, tabs,
  input, pagination, page motif) and a `SurfaceHost` interface: the WebSocket client and SAGE
  requests, connection state, scroll restore, validity and companion reviews, confirm, HTTP and
  roster requests. The WebUI keeps its old module paths as re-exports and registers its host
  (`webui-surface-host.ts`); its 141 SAGE tests now mock the package modules. The vector panel's
  CSS moved with the panel, and the workbench component layer of `index.css` is its own file
  (`components-layer.css`) so the desktop can load it.
- Desktop: `ProjectSage` mounts the shared `SageTabs` inside `SurfaceFrame`, which scopes the
  WebUI theme tokens to `.ws-surfaces` (generated from the WebUI stylesheets by
  `scripts/sync-surface-theme.ts`, following the desktop's mode and palette), provides the WebUI
  catalogs through `react-i18next`, a dialog portal inside the theme scope and a confirm dialog.
  Tailwind loads only its theme and utilities, scanning only the shared package; the desktop's
  element resets moved into the `base` layer so they no longer override shared component classes.
  The old desktop SAGE pages (`ProjectKnowledge`, `ProjectMemory`, `SageAudience`,
  `SageRecordDetails`, `SageRelationGraph`, `SageValidityReview`, `VectorMemoryEntries`,
  `SageInjectionHistory`) are removed.
- Replies: a project journal holds every frame the engine sent (106 and 358 MB on this machine),
  so a window that replays it from the start answered requests only minutes later. The session
  host can now report the journal's end (`project.events` with `tail: true`, after the last
  complete line; Rust test `a_tail_reader_starts_after_the_last_complete_line`), and the surfaces
  read replies from there (`journal-tail.ts`): a reply reaches a surface when it carries a request
  id the surface sent or none at all. A host from an older build is paged past without handing
  anything on. Tests: `journal-tail.test.ts`.
- Seen in the native window on build `29683fd1670d-fbbeb443a074` after restarting the project
  services host: the WrongStack project's library (15,681 memories, 5,222 active, 1,362 stale or
  contradicted, 15,477 graph edges), the review/deleted/health tabs and the vector lens.
- Open: the native harness `sage` scope still drives the removed desktop pages and must be
  rewritten for the shared surface. Project journals grow without a bound; every new window still
  replays them for the project stream. Old project-services hosts from earlier engine builds keep
  running (one from build `0e0eff651da9` was still up).
- Checks: desktop 703 tests and WebUI 6,230 tests pass; typecheck clean for the desktop, the
  WebUI and the package; test typecheck has no new diagnostics; architecture health passes; host
  Rust tests 30 of 30.

### Brain council decisions in the conversation (2026-11-03)

- A Brain council (one provider call per seat) now leaves the WebUI's decision card in the
  desktop conversation: verdict, vote distribution, each seat's persona, model, vote and
  rationale, judge, deliberation rounds, tokens, duration and warnings such as a correlated panel.
- `packages/project-surfaces/src/council` holds the card, its seat card and the panel fold
  (`applyCouncilVote`, `applyCouncilResolution`, `noteCouncilQuestion`, `councilDecisionData`,
  `councilDecisionText`). The WebUI council log store and its brain handler call the same
  functions; its old module paths re-export them.
- Desktop: `brain.event` frames reach every conversation of a project, so the reducer folds only
  this conversation's (`council-decisions.ts`). A resolution that changes its panel adds one
  message carrying the decision; a replayed or older resolution adds none. `CouncilCard` loads on
  first use, so the shared stylesheet stays out of the chat's startup bundle. Tests:
  `council-decisions.test.ts`; the WebUI council tests (208) pass unchanged.
- Not yet seen in the native window: no council has run in this machine's journals.

### Kanban supervisor status no longer floods the journals (2026-11-03)

- The project journal of 371 MB was 92% `kanban.supervisor.status` frames (139k of 151k lines in
  ten hours, 164 boards), and a 1.9 GB conversation journal held 767k of them: the supervisor
  broadcast every audit of every board every ten seconds. It now broadcasts a board when the audit
  finds something new, and an unchanged snapshot at most every five minutes (commit `2ca6e2695`,
  test in `packages/cli/tests/kanban-supervisor.test.ts`). The engine binary needs a rebuild
  before the desktop sees it; journals already on disk keep their size.

### Agent office is the WebUI's own office map (2026-11-03)

- Projects have an Agent office page (Project tools > Agent office): the WebUI's office map with
  its two views, the desk office (one room per live session: agents at desks, their tools, mail,
  todos and the break room) and the topology canvas (Fleet HQ, clients, agents, Mailbox Hub,
  live feed, minimap, broadcast), plus its display settings beside it.
- `packages/project-surfaces/src/office` holds the office components, the office settings store,
  the session watch and agent transcript panels, and the data shapes they render (live
  sessions, fleet agents, mailbox, activity events), which the WebUI stores now re-export. The
  components read an `OfficeFeed` from the host: the WebUI's feed reads its monitor, fleet,
  mailbox, activity and session stores; message markdown is the host's (`Markdown`).
  `OfficeWorkspace` is the office tab of both apps. Mailbox retention, the session snapshot's
  context clamp and the mailbox activity entry are shared functions (`feed-model.ts`).
- Desktop: `desktop-office-feed.ts` builds the feed from the project's frames: the session
  registry snapshot (`sessions.status_update`, asked for at once through `/api/fleet/ping`), the
  mailbox (asked for on start, after mailbox traffic and at most every five seconds with the
  snapshot) and mailbox sends as the activity feed. Fleet agents and their transcripts are
  conversation frames and stay empty here; the snapshot already carries each agent's tools,
  mail, todos and activity. A canvas surface fills the project page (`SurfaceFrame fill`), and
  the office stylesheet's dark rules follow the desktop's `data-mode`. Tests:
  `desktop-office-feed.test.ts`.
- Fixed for both apps: the activity feed read a send only as `mailbox.sent`, but the mailbox emits
  `mailbox.message_sent`, so every send showed as a delivery; and agent and client heartbeats
  (4,556 of 4,576 mailbox frames in this project's journal) each made a `← ?` entry. Sends now
  read as sends and heartbeats make no entry (`viz-store.test.ts`).
- Seen in the native window on build `c9e8c6188af8-9c5c09cb1682`, light and dark: the office and
  topology views with this machine's two live sessions and the mailbox hub (three messages),
  no page errors.
- Open: desktop sessions register in the session registry as `webui`, so the office labels them
  "WebUI"; the minimap and zoom buttons keep React Flow's light colors in dark mode (as in the
  WebUI).
- Checks: desktop 707 tests and WebUI 6,232 tests pass; typecheck clean for the package, the
  WebUI and the desktop; architecture health passes.

### Kanban is the WebUI's own board (2026-11-03)

- The desktop Kanban page renders the WebUI's board: the paged board sidebar with its
  active/orphaned split, the Focus, Board, Tree, Contract Map and Verification views, the task
  inspector (definition, execution, evidence, breakdown, history), the Kanban Agent supervisor
  bar, queue health, run controls, decomposition approval and the board cleaner.
- `packages/project-surfaces/src/kanban` holds those components, the Kanban store, the task
  activity, risk, intelligence and verification panels, the SDD flow graph, and the shared
  pickers and chips (`ui/ModelPicker`, `ChipMultiSelect`, `empty-state`, `hue-chip`,
  `progress-ring`, `anchored-popover`); the WebUI keeps its old paths as re-exports. The surface
  reads a `KanbanHost` from the host: requests and frames, the conversation that stamps writes,
  fleet agents for the live-session split, model candidates, a default model, the live-run link
  and two slots for an application's own board and task panels. `kanban.css` (the board
  scrollbar and the SDD graph animations) is imported once by each application.
- Desktop: `ProjectKanban` binds every Kanban frame (`bindKanbanFrames`, the store's 45 reply
  types plus `kanban.task.activity.add` and `kanban.contract.configure`) and clears the store per
  project; a run asking for its board selects it once the list has it. The desktop keeps its own
  tools in the slots: contract map editing, task-graph export and a board from a list of tasks
  (`KanbanBoardTools`), and chain, merge, metrics, copy or move to another board and releasing a
  claim (`KanbanTaskTools`, in the inspector's Breakdown tab). The old desktop board, inspector,
  execution, breakdown, boundary, queue-health, board-actions and field-conflict modules are
  removed, and `kanban.css` keeps only the rules other pages still use.
- Fixed for both apps: board history never loaded (the store marked the request in flight but
  nothing sent `kanban.board.history`); a board's presence list showed every stale entry (30+
  supervisor visits from 277 hours ago pushed the columns off screen), and now shows active
  entries and the three most recent others with "+N earlier" (`kanban-board-presence.test.tsx`).
- Seen in the native window on build `2c843ed29da3-c5436fe756a5`, light and dark: this
  project's 151 boards, a 22-task board, a task's inspector and its Breakdown tab with the
  desktop task tools, the supervisor reporting "checked 10s ago"; no page errors.
- Open: the native harness `kanban` scenarios (`native-kanban-execution.mjs`,
  `native-kanban-run.mjs`) drive the removed desktop board and must be rewritten.
- Checks: desktop 697 tests and WebUI 6,235 tests pass; typecheck clean for the package, the
  WebUI and the desktop; architecture health passes except a hotspot in another session's
  in-progress `packages/core` change.

### Code Atlas is the WebUI's own atlas (2026-11-03)

- The desktop Code Atlas page renders the WebUI's atlas: the code tree with search, the
  dependency canvas (layers, relations and subsystem layouts, smart scope, blast overlay,
  relation filters), the relation inspector with its guided tour and path finder, and the live
  agent overlay, event stream and file activity drawer.
- `packages/project-surfaces/src/atlas` holds those components, the graph model, the activity
  and index stores and the activity extractor; the WebUI keeps its old paths as re-exports, and
  `lib/arrow-pane-registry` moved with the tree. Graph reads go through the host's `fetch`. An
  `AtlasHost` adds an application's own parts: the code-assist panel, header controls, views
  beside the map (shown as tabs that replace the canvas) and evidence about the selected node.
  The WebUI passes its `CodeAssistPanel`.
- `atlas/frames.ts` feeds engine frames to the stores (`applyAtlasFrame`, `bindAtlasFrames`).
  The WebUI's socket handlers now call it for the tool, codemap and file-saved frames, so both
  applications read activity the same way.
- Desktop: `ProjectAtlas` binds the project journal's frames (watcher file events and index
  updates) and clears the activity store per project. Only the host's panels read the engine
  state, so the map does not render again on every engine frame. The desktop keeps its own
  parts: the Index project control with build status, the Subsystems, Dependency matrix and
  Change impact views, file evidence (WrongTrace signals, open in the file workspace, SAGE
  knowledge, file history) and its code assist with the before/after review of editing runs.
  The old page, its explorer, tour and route finder are removed (the shared inspector has a
  tour and a path finder), and `atlas.css` keeps only the rules other pages still use.
- The shared surfaces use the WebUI's 9px scrollbars on the desktop; the canvas toolbar showed
  the platform's thick ones.
- Seen in the native window on build `5e49caddf229-c5436fe756a5`, light and dark, on the
  WrongMemory project: the package map, a file's symbols, a selected symbol with its inspector,
  evidence and code assist, and the three analysis views; no page errors. On WrongStack the map
  loaded once (71 packages, 1,894 links) and then timed out: its codebase-index server has kept
  one core busy since the engine started, and today's log shows the startup index exceeding its
  240-second watchdog repeatedly. That is separate from this change.
- Open: the native harness `atlas` scenario (`native-atlas.mjs`) drives the removed page and
  must be rewritten.
- Checks: desktop 696 tests and WebUI 6,235 tests pass; typecheck clean for the package, the
  WebUI and the desktop.

### Session Story in the desktop (2026-11-03)

- A conversation's Tools menu opens "Session story", the WebUI's Session Story view: the
  agent lanes and activity chart, the replayable timeline with filters, the context window over
  time, model performance and evidence, tool and file tables and the team constellation, read
  from the conversation's Chronicle history.
- `packages/project-surfaces/src/story` holds the view, its dashboards, the story model and
  statistics, the context timeline and the Chronicle view types; `lib/dashboard-primitives`
  moved with them, and the WebUI keeps its old paths as re-exports. The view reads a
  `StoryFeed` from the host: the conversation and its start, the project root, whether a turn
  is running, the latest request, sub-agents, mail, memory-injector runs, a pending request to
  open the context timeline, an abortable Chronicle query, a mailbox refresh and the way back.
  The history hook keeps its 15-second reply limit and now abandons a query it stops waiting
  for, so a reply that never arrives no longer leaves a listener behind.
- Desktop: `SessionStory` reads the conversation's engine state through a React context
  (`desktopStoryFeed`): the start time and Chronicle capability from `session.start`, mail from
  the `mailbox.messages` reply and memory runs from the conversation. Chronicle queries run as
  engine commands; sub-agent lanes come from the Chronicle records.
- Seen in the native window on build `b67b706729fb-c5436fe756a5`, light and dark, on a new
  WrongMemory conversation: the story header and cards, Overview, Timeline, Context, Models and
  Tools; the Chronicle query answered without error (an empty conversation has no events). No
  page errors.
- Checks: desktop 702 tests and WebUI 6,235 tests pass; typecheck clean for the package, the
  WebUI and the desktop.

### Engine diagnostics in the desktop (2026-11-03)

- A project's "Engine diagnostics" page (project tools and the project overview) shows the
  WebUI's debug dashboard for the project engine: file-watcher counters, process memory, heap,
  V8 heap limit and uptime, the live WrongStack processes with their memory and workload, and
  the codebase-index server's connection, health and queue. Both reads go through the host's
  `fetch` (`/debug/system`, `/debug/watcher-metrics`), which the desktop bridge already allowed.
- `packages/project-surfaces/src/diagnostics` holds the dashboard and its parts; the WebUI keeps
  its old paths as re-exports. The Node memory and CPU reading types are declared locally, so the
  package needs no Node types.
- Not ported: the WebUI's analytics view reads an event buffer that no client fills (nothing
  posts to `/api/analytics`), and its sessions and usage are already the desktop's Live fleet
  and Usage pages; refresh-debug compares the WebUI's own browser stores.
- Seen in the native window on build `eaf38d2a4d0c-c5436fe756a5` on WrongStack: engine PID 3140,
  the processes table and a healthy codebase-index server; no page errors.
- Checks: desktop 702 tests and WebUI 6,235 tests pass; typecheck clean for the package, the
  WebUI and the desktop.

### Plan quota and model tests in the desktop settings (2026-11-03)

- WrongStack settings gain two Diagnostics sections with the WebUI's pages on the profile engine.
  "Plan quota" shows every metered account (subscription plans, gateway pools, prepaid balances)
  with the profile's default model marked, refreshed on open, every few minutes and on demand.
  "Model tests" picks a saved provider, lists its catalog models, runs the selected ones, and
  marks favorites, re-enables or disables failing models (dropping them from favorites and
  fallback chains). The desktop's own Provider diagnostics section is unchanged: its health
  statuses, audit, manual model-ID test runs with timeout and token limits, and run history.
- `packages/project-surfaces/src/providers` holds both pages, the quota model, cards and feed,
  the quota store and the provider-test model; `lib/model-filter` (the WebUI's quick-model
  filter) and `safeId` moved with them, and the WebUI keeps its old paths as re-exports. The
  pages read a `ProviderHost`: the connection, whether it is up, the active model, the model
  preferences with a writer, the models in use, and optional ways back and to settings.
  `providers/frames.ts` applies `provider.quota` frames; the WebUI's socket handler uses it too.
- Desktop: `BackendStream.listen` hands each read event to listeners, so a surface on the profile
  engine receives its replies (`profileSurfaceHost`). Preferences come from `prefs.updated` and
  save through `prefs.update`.
- Not seen in the native window: on this machine the profile engine's connection dropped at
  16:28 ("desktop.disconnected"), and since then no new window opens WrongStack settings ("Loading
  your WrongStack profile…"), the build before this change included. Restarting the services
  host would restore it. The engine build itself currently fails in another session's
  in-progress `packages/core` change, so this build reused the last engine binary.
- Checks: desktop 706 tests and WebUI tests pass; typecheck clean for the package, the WebUI and
  the desktop.

### Context dashboard in the desktop (2026-11-03)

- A conversation's Tools menu opens "Context dashboard", the WebUI's `context` view: context
  pressure with the soft/hard/max axis, the session (provider, model, mode, context mode,
  project, uptime), what the next request is made of (system prompt, tools, messages, top tools),
  the threshold map, the compaction engine, cache residency and history retention, per-agent
  footprints, the conversation's memory panels and token metrics. The desktop's own "Context &
  instructions" dialog (compaction, repair, clear, the context editor, modes) is unchanged; the
  WebUI's context editor is a dialog too, so there was no standalone editor page to port.
- `packages/project-surfaces/src/context` holds the dashboard, its sections, primitives,
  residency section and `ContextBar`; the WebUI keeps its old paths as re-exports. The view reads
  a `ContextFeed`: the conversation and its token use, model and modes, agents with a context
  footprint, a key whose change means a new connection, an abortable `context.debug` request,
  the application's memory panels and the way back. A newer request (refresh, another
  conversation) cancels the one before it, so a late reply no longer replaces the breakdown on
  screen.
- The page header stays on top while scrolling; it was translucent (the zone tint was its only
  background, and Tailwind utilities override the page CSS layer), so cards showed through it.
  It is now opaque with the tint as its own layer, in the WebUI as well.
- Desktop: `SessionContextDashboard` reads the conversation's engine state through a React
  context: tokens and window from the context usage, mode and start from `session.start`, the
  context mode from the newest of `context.mode.changed`, `context.modes.list` and
  `session.start`, the leader's iteration while a turn runs, and the SAGE memory panel the
  desktop already had. The breakdown is a `context.debug` engine command; a reply that is not a
  breakdown shows its message.
- Seen in the native window on build `b7bec339b8ca-c5436fe756a5`, light and dark, on a
  WrongMemory conversation: every section rendered from live data (glm-5.3-flash on
  zai-coding-plan, 1.0M window, balanced mode, 6.3k system prompt); no page errors.
- Checks: desktop 710 tests and WebUI 6,239 tests pass; typecheck clean for the package, the
  WebUI and the desktop.

### Slash commands in the desktop composer (2026-11-03)

- The composer already completed and ran 22 desktop commands; it now has 45, grouped by
  category in `/help` with their arguments and aliases. New: this conversation's tools
  (`/dashboard`, `/story`, `/usage` with `/stats` and `/cost`, `/activity`, `/processes` with
  `/ps` and `/kill`, `/side-effects`, `/mcp-tasks`, `/plan`), project pages (`/goals`,
  `/fleet` with `/agents`, `/office`, `/roster`, `/worktree`, `/automations`, `/chronicle`,
  `/diag`), and the WebUI's agent commands: `/review [focus]` (`/cr`), `/fix [error]` and
  `/suggest` send the WebUI's prompts; `/autonomy`, `/mode`, `/yolo` and `/nextsteps` show the
  conversation's setting without an argument and change it with one, through the same engine
  operations as the composer's controls (`autonomy.switch`, `mode.switch`, `prefs.update`).
  `/load` and `/resume` open recorded conversations.
- `/review` used to open the Changes view; that is `/diff` and `/changes` now, and `/review`
  asks the agent for a review as in the WebUI.
- Not ported: the WebUI's proof-driven hunts (`/bughunt` and the rest launch builtin prompts
  with their own result cards), `/goal` subcommands, `/brain`, `/mcp`, `/doctor`, `/browser`,
  `/working-dir`, `/terminal`, `/new`, `/export`, the F-key panels and `/exit`.
- `desktop-commands.ts` holds the catalog and parsing, `desktop-command-runner.ts` runs a draft
  against the composer (handled, refused with the draft kept, or sent as a prompt) and
  `DesktopCommandHelp` lists them; the composer shrank by 42 lines.
- Seen in the native window on build `95b457567c24-c5436fe756a5`, light and dark, on a
  WrongMemory conversation: the suggestions with argument hints, the grouped help, `/yolo`
  reporting that conversation's YOLO+ and `/stats` opening Usage & cost; no page errors.
- Checks: desktop 720 tests pass; typecheck and Biome clean.

### First-run setup in the desktop settings (2026-11-03)

- WrongStack settings gain "Quick setup", the WebUI's setup screen on the profile engine: the
  popular providers as key cards (save a key, probe it, get-a-key and referral links), the rest
  of the catalog, a self-hosted or OpenAI-compatible provider with its models, then the model
  picker and "Start Session" / "Save Configuration". A profile that still needs a provider
  opens settings on this section; the conversation's "Configure provider" banner leads there.
  "Start Session" makes the choice the profile default and returns to the conversation that
  opened settings, as the desktop's own provider form does; "Save Configuration" reports the new
  default. The desktop's "Providers & models" form is unchanged.
- `packages/project-surfaces/src/setup` holds the screen, the key card, the custom provider
  section, the model editor and their helpers; `ProviderLogo`, `provider-brand`,
  `useFieldKeyboardNav` and `ScrollArea` moved with them, and the WebUI keeps its old paths as
  re-exports. The screen reads a `SetupHost`: the profile connection, whether it is up, the
  current model, notices, the sources of an updated popular-provider list (the WebUI's served
  and published copies; the desktop uses the list built into the app) and `chooseModel`.
  The package now depends on `@wrongstack/providers` (the popular-provider catalog), `qrcode`
  (referral codes) and `@radix-ui/react-scroll-area`, as the WebUI already did.
- The desktop ships the WebUI's provider logos and their MIT license under
  `public/provider-logos`; a test keeps the two copies byte-identical.
- The desktop's surface translations now load the WebUI's `setup` namespace too (they had
  only `common` and `activity`, so the screen would have shown its keys);
  `tests/surface-i18n.test.ts` checks that every namespace the shared surfaces use is loaded.
- Not seen in the native window: the profile engine on this machine is still disconnected
  ("Loading your WrongStack profile…" since 16:28), so settings do not open in any build.
  Covered by a WebUI test that drives the screen on a fake host (catalog, key save, probe,
  model list, start and save, a refused model) and by desktop tests of the model choice.
- Checks: desktop 723 tests and WebUI 6,241 tests pass; typecheck clean for the package, the
  WebUI and the desktop.

### Requirement intake against the WebUI's intake view (2026-11-03)

- Compared field by field: the desktop's SDD → Requirements page already covers the WebUI's
  `intake` view (file a request verbatim with title, type and priority, a retry-safe create
  with an idempotency key, the record list, the original request, summary, business goal,
  expected outcome, target users and constraints, and starting SDD from a record) and adds what
  the WebUI does not have: editing, clarifying questions and answers, resources and
  suggestions, status changes with reasons, search and status filter, and drafts that survive a
  restart.
- The two things only the WebUI showed are now in the desktop too: a copy action on the
  original request, and the VIBE protocol marker (`isVibeMode`), as "VIBE" in the list and a
  "Protocol" row in the record.
- The record's request, summary, fields and lists moved into `RequirementSummary`, with the
  field readers in `requirement-values.ts`; the page shrank by 40 lines and its hotspot ratchet
  follows.
- Not seen with a record in the native window: none of the projects on this machine has a
  requirement, and none was created for the check. The empty page renders as before on build
  `344812107029-c5436fe756a5`; `tests/requirement-summary.test.ts` renders the record part.
- Checks: desktop tests pass; typecheck and Biome clean.

### Display language for the shared pages (2026-11-03)

- Appearance gains "Display language": English, Türkçe, Deutsch, Français, Italiano, Español
  and Português (Brasil), each under its own name. It is the profile's shared `uiLocale`, the
  same setting the WebUI and CLI use (saved with `prefs.update`), so choosing it in one place
  changes it everywhere.
- The pages shared with the WebUI (SAGE memory, Kanban, Code Atlas, the office, session story,
  the context dashboard, engine diagnostics, plan quota, model tests and quick setup) follow it:
  each surface frame reads the profile's `uiLocale` and switches the WebUI catalogs, which load
  the other languages on demand. Without a chosen language they stay in English, as before.
  The rest of the desktop is still English only; translating its own screens is the remaining
  part of this gap.
- The WebUI's language list and locale matching (`languages.ts`) moved to
  `@wrongstack/project-surfaces/lib/languages`; the WebUI keeps its path as a re-export.
- Seen in the native window on build `1091aa3e67f7-c5436fe756a5`: the picker with the seven
  languages under Appearance. It is disabled there because the profile engine on this machine is
  still disconnected; the setting was not changed for the check, since it is shared with the
  WebUI and CLI.
- Checks: desktop 730 tests pass; WebUI i18n tests pass; typecheck and Biome clean.

### Proof-Driven Hunt commands (2026-11-03)

- The composer runs the WebUI's seven hunts with the same names and aliases: `/bughunt`,
  `/sechunt` (`/secproof`), `/racehunt` (`/leakhunt`, `/flakehunt`), `/debloat` (`/deadcode`,
  `/excise`), `/uipolish` (`/a11yhunt`, `/uihunt`), `/typehunt` (`/boundaryhunt`) and `/testgap`
  (`/covhunt`, `/invarianthunt`). Each takes `[--rounds 1..10] [scope]`, `stop` or `help`; they are
  listed under "Hunts" in `/help` and in the slash popup.
- Starting one does what the WebUI does: it turns subagents off for the conversation (the
  read-only companions stay), reads the builtin protocol, and sends round 1 with the run rules
  ("desktop run configuration"). The first round's text is built by the same shared function as
  the WebUI's, so both send the same instruction apart from the client name.
- Each finished round (status `done`) starts the next one, until the requested count. Every
  round's prompt carries the WebUI's hunt metadata, so the conversation itself says which round
  is running: nothing else is stored. Only a result that arrives while the conversation is open
  starts a round by itself; a hunt whose round finished while it was closed, or whose next round
  could not be sent, shows "paused after round n/m" with Continue and End hunt.
- `/<hunt> stop` lets the running round finish and starts no further round; between rounds it
  ends the hunt. Automatic next-step continuation waits while a hunt has rounds left.
- A round is shown in the transcript as a card (hunt name, "Round n of m", scope) instead of
  its protocol text; Copy still copies the full prompt.
- The hunt argument grammar, aliases and message format moved to
  `@wrongstack/project-surfaces/lib/bug-hunt-commands` and `lib/bug-hunt-message`; the WebUI keeps
  its paths as re-exports and its router uses the shared parser.
- The queued-prompt panel moved out of the composer into `ComposerQueue.tsx` (no change in
  behaviour), which keeps the composer under its size ratchet.
- Not seen in the native window yet; running a hunt changes code in the project, so it was not
  started for the check.
- Checks: desktop 741 tests pass (the context-editor test now formats its expectation with the
  runtime locale, since Node on this machine prints `1.200`); WebUI hunt, slash-routing and
  bug-hunt store tests pass (215); typecheck and Biome clean.

### Failed-run recovery and message actions (2026-11-03)

- A run that ends `failed` now shows its error above the composer with Continue, as the WebUI
  shows it under the failed answer (the top error banner no longer repeats the same message).
  Continue sends the WebUI's resume prompt. Extra lines of the error fold under Details.
- In `auto` mode a run a provider killed on a recoverable error resumes by itself after a
  countdown with Cancel, using the shared policy in
  `@wrongstack/contracts/types/failed-run-resume`: numbered resume prompts with the provider's
  reason, a growing wait, at most three in a row, then "Automatic resume paused" until a run
  completes. Only a failure that arrives while the conversation is open arms the countdown, so
  reopening an old failure never sends anything on its own. A stopped run (`aborted`) shows
  nothing.
- Every message gets actions next to Copy. A prompt has "Edit in composer", which puts its text
  and file references in the composer (disabled while the composer holds a draft, since it
  would replace it; hunt rounds have none). The latest answer has "Ask again", which sends the
  prompt behind it again through the same path as the History tab's retry (disabled while a turn
  runs). An answer can switch to its Markdown "Source". Unlike the WebUI's edit and regenerate,
  these do not hide later messages: the transcript stays the engine's journal, and rewinding the
  engine's context stays in the History tab.
- The message rendering moved out of `EngineWorkspace.tsx` into `TranscriptMessage.tsx`.
- Not verified in the native window: on this machine every conversation's engine is still
  disconnected, so conversations stay on "Loading this conversation…". The slash popup was seen
  listing `/bughunt` with its usage on build `80febebbf29a-c5436fe756a5`.
- Checks: desktop tests pass (745, plus the graph-layout timing test, which passes alone and
  fails only under full-suite load); typecheck and Biome clean.

### Keyboard shortcuts (2026-11-03)

- Function keys open the views the WebUI's F-key panels show, where the desktop has them: F2
  live fleet, F3 roster, F4 worktrees, F5 plan, F8 processes, F9 goals, F10 recorded
  conversations, F11 office. Each opens what its slash command opens (`/fleet`, `/roster`,
  `/worktree`, `/plan`, `/processes`, `/goals`, `/sessions`, `/office`), so the two cannot drift.
  F1, F6, F7 and F12 stay unbound: the desktop has no session side panel, todo panel, queue
  panel or status-line picker of its own.
- `?` (outside a text field) or F1 lists every shortcut. Ctrl+/ focuses the composer. Esc in
  the composer stops a running turn (after closing an open popup). Ctrl+N starts a new session
  and Alt+1…9 switches between open conversation tabs. Keys are ignored while a dialog is open.
- Not verified in the native window, for the same disconnected-engine reason as above.
- Checks: desktop tests pass (749, plus the graph-layout timing test, which passes alone);
  typecheck and Biome clean.

### Find in conversation (2026-11-03)

- Ctrl+F in the chat view opens "Find in conversation", the WebUI's chat search: it counts the
  matching messages, Enter / Shift+Enter (or the arrows) step through them, matching messages
  are outlined and the current one more strongly, and a match among the earlier messages that
  are not rendered yet loads them before scrolling to it. Esc closes it. Match case is offered.
- It searches each message's visible text (a prompt without its file-reference block), not tool
  output.
- It reuses the file viewer's find bar, which now takes the names it shows; the file viewer's
  labels ("Find in read-only source", "N matches on M lines") are unchanged, so the native file
  scenario still matches them.
- Not verified in the native window, for the same disconnected-engine reason as above.
- Checks: desktop tests pass (751, plus the graph-layout timing test, which passes alone and
  now fails under full-suite load on this machine in every run of this session); typecheck and
  Biome clean.

### Message times and day separators (2026-11-03)

- Each message shows the time it was written beside "You" / "WrongStack" (the full date and
  time on hover), and a conversation that spans days shows a day line ("Today", "Yesterday", or
  the date) where the day changes, as the WebUI does.
- The times come from the engine journal: the native host now stamps every frame it writes with
  the time it received it (`at`, epoch ms). Token deltas and progress ticks stay unstamped, since
  they are most of the journal; an answer takes the time of the frame before its first delta.
  The user's own prompts were already stamped. Frames already in a journal keep no time, so
  messages from before this build show none.
- Checks: Rust `engine::tests` pass (5, with a new stamping test); desktop tests pass (755, plus
  the graph-layout timing test, which passes alone); typecheck and Biome clean.
- Not verified in the native window, for the same disconnected-engine reason as above.

### Code highlighting in answers (2026-11-03)

- Code blocks with a named language are highlighted, as in the WebUI: the same
  `rehype-highlight` 7.0.2 (now a desktop dependency, already in the workspace) and the WebUI's
  palette, mapped onto the desktop's theme tokens for light and dark. Code without a language
  stays plain.
- The Markdown allowlist now admits `span`, which only the highlighter produces: raw HTML in a
  message is still skipped before the allowlist applies, and the existing "does not execute
  HTML" test still passes.
- Checks: desktop tests pass (758); typecheck and Biome clean.

### Turn duration and running time (2026-11-03)

- A finished turn's line under its answer now ends with how long it took ("2 iterations · …
  · 1 min 03 s"), from its first iteration to its result, as the WebUI's run summary shows. The
  times are the journal's frame times, so turns recorded before this build show no duration.
- "WrongStack is working…" counts the running turn's time each second.
- Checks: desktop tests pass (760, plus the graph-layout timing test, which passes alone);
  typecheck and Biome clean.

### Next steps in one click and the draft counter (2026-11-03)

- Suggested next steps can now be sent directly, as in the WebUI: choose steps, optionally write
  "Your message", and "Send N steps" sends them together as one prompt (the composer's draft,
  references and attachments stay as they are). "Add selected to draft" still adds them to the
  draft to edit first. Sending resets the automatic-continuation count like any prompt the user
  sends.
- The composer shows the WebUI's draft counter in its corner: characters, and for drafts of 400
  characters or more a rough token count (4 characters a token) and, when the model's window is
  known, how full the context would be with it, marked from 85% and again from 100%.
- The next-steps panel and the automatic-continuation countdown moved out of the composer into
  `TurnFollowUps.tsx`; the composer's line ratchet drops to 1,068.
- Checks: desktop tests pass (762, plus the graph-layout timing test, which passes alone);
  typecheck and Biome clean. The native next-steps scenario's button label is unchanged.

### Tool output actions and generated-image previews (2026-11-03)

- A tool call's output (in the Activity view and in each turn's "Worked with N tool calls")
  has Copy and Save beside its heading, and shows the exit code when the output ends with one
  ("exit code: 1", "[exit 2]"), marked when it is not 0. This is the WebUI tool card's rule.
  Both take the output the engine reported, which for a long result is a preview.
- An `image_generate` call shows the pictures it saved under its output, as the WebUI's tool
  card does: each file its result lists is read from the project with `files.image`, one after
  another, and toggles between a thumbnail and full width; a file that is too large, not an
  image or unreadable says so.
- Checks: desktop tests pass (766, plus the graph-layout timing test, which passes alone);
  typecheck and Biome clean. Not verified in the native window, for the disconnected-engine
  reason above.

### New-message count on Jump to latest (2026-11-03)

- When the reader has scrolled up, "Jump to latest" says how many messages arrived since
  ("Jump to latest · 3 new"), as the WebUI's jump button counts unread messages.
- Checks: typecheck and Biome clean; the count lives in the conversation view, which the node
  test runner cannot render (it needs the native engine bridge), so it has no unit test.

### Subagent transcripts (2026-11-03)

- Once a conversation has subagents, a row of tabs over it switches between "Conversation" and
  each agent, as the WebUI's agent tabs do. A tab shows the agent's name, its status (a pulsing
  light while it runs, red when it failed or timed out) and its task on hover.
- An agent's tab shows its own transcript, read only: its replies as Markdown, its thinking
  folded, each tool call joined with its result (Running…, Completed or Failed, with the call and
  the result text), errors and status changes. A note says that what you send goes to the
  conversation's leader. The conversation stays mounted underneath, so going back keeps its
  scroll place and Find.
- The transcripts come from the engine's `agent.timeline.message` and `agent.status_changed`
  frames, folded as the WebUI's fleet store folds them (streamed text of one iteration joins into
  one entry; each agent keeps its newest 600 entries). They are in the conversation's journal, so
  reopening a conversation rebuilds them; a context reset clears them.
- Not ported: the WebUI tab bar's per-agent stop (the WebUI's button stops the whole session's
  run, which the desktop's Stop already does).
- Checks: desktop tests pass (768, plus the graph-layout timing test, which passes alone);
  typecheck and Biome clean. Not verified in the native window, for the disconnected-engine
  reason above.

### Repository chip in the status bar (2026-11-03)

- The conversation's status bar shows the WebUI dock's git chip: branch, commits ahead (↑) and
  behind (↓), lines added and deleted, and untracked files (N?), each only when non-zero, read
  with `git.info`. Outside a repository there is no chip.
- The WebUI polls every 30 seconds. On the desktop every reply is also written to the
  conversation's journal, so it reads once on opening and then every minute, and only while the
  window is visible.
- Checks: desktop tests pass (770, plus the graph-layout timing test, which passes alone); the
  chip's test renders it in jsdom with a stand-in engine; typecheck and Biome clean.

### Memory count in the status bar (2026-11-03)

- When the memory injector keeps memories in the conversation's context, the status bar shows
  "Memory N" (the WebUI header's memory badge); it opens the context details, which list the
  injector's runs and the memories that entered and left.
- Checks: a status-bar test covers the count; desktop tests and typecheck pass.

### YOLO level in the composer (2026-11-03)

- Beside the continuation mode, the composer has the conversation's YOLO level, as the WebUI's
  session panel offers it: "Approvals on", "YOLO" (calls run without asking; damaging kinds still
  ask) and "YOLO+" (nothing asks; deny rules still refuse). It saves with `prefs.update` exactly as
  `/yolo off|on|plus` does, and shows the engine's reported level.
- Checks: the continuation-control test covers both selects; desktop tests pass (771, plus the
  graph-layout timing test, which passes alone); typecheck and Biome clean.

### Compact conversation density (2026-11-03)

- Appearance gains "Conversation density": Comfortable (as before) or Compact, the WebUI's
  compact view: messages, their text and headings sit closer and the conversation's padding
  shrinks. It is saved with the rest of the desktop's appearance (`settings.save appearance`), so
  it follows every window.
- Checks: parsing and applying it are tested (jsdom); desktop tests and typecheck pass.

### Conversation loading progress (2026-11-03)

- While a long conversation is read for the first time, "Loading this conversation…" now says
  how far it got ("25% · 3.0 MB of 12.0 MB"), as the WebUI's transcript restore shows percent
  and bytes. The native host's journal pages report the journal's length (`size`) for this.
- Checks: Rust `engine::tests` pass (the page-limit test also checks `size`); the progress text
  and its reset on catching up are tested; desktop tests pass (one load-sensitive timing test
  aside, which passes alone); typecheck and Biome clean.

### Run sounds (2026-11-03)

- The WebUI's chimes: a soft two-note chime when a run in the open conversation finishes, if
  Appearance > Sounds is "Chime when done" (off by default; choosing it plays the chime once),
  and an insistent three-note chime whenever a tool asks for approval, always, as in the WebUI.
  History read from the journal never chimes.
- The synthesized chime (`chime.ts`, Web Audio, no asset) moved to
  `@wrongstack/project-surfaces/lib/chime`; the WebUI keeps its path as a re-export.
- Not ported: the WebUI's operating-system notifications when the window is hidden; on the
  desktop they need a native notification plugin, which is a separate decision.
- Checks: desktop tests pass (778); the sound hook is tested in jsdom with stand-in chimes; WebUI
  tests that touch the chime pass (44); typecheck clean for the desktop, WebUI and package.

### Actions in the Ctrl+K palette (2026-11-03)

- The palette lists actions beside projects and conversations, as the WebUI's command palette
  does: start an agent session or a terminal, open WrongStack settings, switch light or dark mode,
  conversation density and run sounds, and open any of the current project's pages (each with the
  slash command that opens it, so typing "/kanban" or "office" finds it). With nothing typed it
  shows the first six; typing searches them all. Choosing one closes the palette first.
- Only the palette's two new lines were committed in `WorkspaceDialogs.tsx`; the file also holds
  another session's unfinished change to the new-session dialog, which stays out of this commit.
- Checks: the actions are tested in jsdom (listing, search, close-then-run, no project); desktop
  tests pass (one load-sensitive timing test aside, which passes alone); typecheck clean.

### Waiting room above the composer (2026-11-04)

- The WebUI's provider waiting room now sits above the desktop composer: provider/model pairs the
  health tracker holds back until their limit resets (blocked or degraded, with the time left,
  the reason and the sibling whose quota tripped a quarantine) and calendar blackouts in force
  now. A pair opens to its last error, counters and error history, with "Release for next probe"
  and "Clear tracking" (which asks first, as Settings > Provider health does). It is hidden while
  nothing waits.
- The room is folded from the conversation's `provider.status.snapshot` and
  `provider.status_changed` frames; once the conversation is live it asks for a fresh snapshot,
  since a replayed journal can still hold pairs that have recovered.
- The calendar helper (`model-calendar.ts`) moved to `@wrongstack/project-surfaces/lib`; the
  WebUI keeps its path as a re-export.
- Checks: the frame folding, the room and the calendar row are tested (10, jsdom for the room);
  WebUI calendar tests pass (55); typecheck clean for the desktop, WebUI and package.

### Cloud routing settings for native cloud connections (2026-11-04)

- A saved Amazon Bedrock, Google Vertex or Azure connection now has the WebUI's cloud routing
  form under Settings > Providers: AWS region, Google Cloud project and Vertex location, or the
  Azure resource name. Values are saved on the profile with `provider.update` and override the
  environment; empty fields fall back to it. The form uses the same validator the engine applies
  (`@wrongstack/contracts/types/native-cloud`), so a value it would refuse is reported before
  anything is sent. Other providers show no form.
- Checks: tested in jsdom (saved values, save, refusal, no form for other types); typecheck clean.

### Recommended MCP servers in the add dialog (2026-11-04)

- "Add MCP connection" now starts from the WebUI's recommended servers: picking one (filesystem,
  GitHub, Context7, Brave Search, …) fills the name, transport, URL or command and arguments,
  states the environment variables it needs, and saves its description, fixed environment and
  tool allowlist with it, disabled, as the WebUI's Recommended tab does. Servers already
  configured are listed as added and cannot be picked again.
- The catalog moved to `@wrongstack/project-surfaces/lib/official-mcp-servers`; the WebUI path
  re-exports it and keeps its config converter, so the core-preset sync test still guards what
  `npx -y` runs on both surfaces.
- Checks: tested in jsdom through the settings page (local and remote picks, saved payload, added
  servers); WebUI sync test passes (17); typecheck clean for the desktop, WebUI and package.

### Engine settings the WebUI already offered (2026-11-04)

- WrongStack settings gained the engine preferences that only the WebUI could change:
  - Execution & permissions: "Require next steps" (`nextStepsMode`) and "Filesystem access"
    (`fsAccess`, any path or the project root);
  - Capabilities: "Read symbols", "Show SAGE memory injection" and the SAGE injection threshold
    (0.72 relaxed to 0.95 strict, stored as a number);
  - Agents & fallbacks: "Favorites only" for derived fallback chains, and the two stream
    watchdogs (silence between chunks, wait for response headers) in seconds, where 0 turns one
    off and an empty field shows and uses the built-in default.
- The setting row moved out of `WrongStackSettings.tsx` into `SettingRow.tsx` and learned field
  labels for select options, numeric selects, a maximum, and fields that may stay unset. A dotted
  field key (`streamTimeouts.hangTimeoutMs`) edits one value inside its setting; clearing it drops
  the value so the engine default applies.
- Checks: new fields, nested-key read/write, the cleared-watchdog patch, the row's unset default,
  numeric select and labels are tested (jsdom for the row); desktop tests pass; typecheck clean.

### Restart all background services (2026-11-04)

- Settings > Health > Background services has the WebUI's "Restart all": it restarts, one after
  another, every running service the engine controls, and reports how many came back and which
  failed, continuing past a failure. Sleeping on-demand services are skipped, since a restart would
  only start them to stop them again; the WebUI transport and governance are never touched.
- Checks: tested in jsdom with a stand-in engine (targets, order, partial failure); typecheck clean.
  No service was restarted for verification.

### Create a kit from the Project Kit page (2026-11-04)

- The Project Kit page has the WebUI's "Create kit": describe the capability, choose a project
  conversation, and the WebUI's instruction (discover existing kits first, extend one where it
  fits, add verification cases, verify the exact revision; with the project root the kit catalog
  reports) goes into that conversation's draft. Sending it stays the user's action there. Without
  an agent conversation it offers to start one.
- Checks: tested in jsdom (instruction text, target choice, no-conversation case); typecheck clean.

### SDD board activity feed (2026-11-04)

- With no task selected, the SDD board shows the WebUI's live activity feed beside its tasks:
  each task pickup, completion, failure, retry, wave, deadlock, conflict or split as a line with
  how long ago it happened, newest first, from the board snapshot's `feed`. Selecting a task shows
  its details as before.
- `SddBoardDetail.tsx` chooses between the two, which also takes three lines out of
  `ProjectSdd.tsx` (hotspot ratchet lowered to 743).
- Checks: tested in jsdom (order, wording, empty feed, selected task); SDD board tests pass;
  typecheck clean.

### Brain deterministic rules in Brain policy (2026-11-04)

- Settings > Brain policy lists the configured deterministic rules, as the WebUI does: in
  evaluation order, each with its action and an "off" mark when disabled, plus any rules the
  loader dropped with its reason. The list is read-only; rules are edited in the global config
  file. It reads the `rules` and `ruleErrors` already in `brain.config`.
- Checks: tested in jsdom (order, action, off, dropped rules); typecheck clean.

### Recorded session summary in history (2026-11-04)

- A recorded conversation in the project's history now opens with a "Session summary", as the
  WebUI's session inspector shows it: token, message, iteration, tool-call (with failures), file
  and compaction totals, the outcome, the tool breakdown by use, the file changes with their tool
  and operation, and an event timeline filterable by label or type.
- It is read with `session.inspect` only when the summary is first opened, so selecting a row
  still reads just the transcript page.
- Checks: tested in jsdom (lazy single read, totals, ordering, filter, failed read); desktop tests
  pass; typecheck clean.

### HQ, proxy and Telegram settings (2026-11-04)

- WrongStack settings has a new "HQ, proxy & Telegram" section with the WebUI's integration
  preferences: WrongProxy routing and its URL; HQ publishing, URL, client token and raw content;
  and, once a Telegram bot token is configured, session-end and delegate notifications, the
  long-running tool threshold, the polling interval (1-60 s) and the notification chat.
- The HQ token is write-only, as the engine keeps it: the field starts empty, typing a new token
  replaces the saved one on save, emptying it keeps the saved one, and the save does not try to
  read it back. The chat ID must be a non-zero integer before the form saves.
- The field registry gained `text` and `secret` kinds, placeholders, a pattern, and fields shown
  only while another setting is on.
- Checks: the section, the token's write-only behaviour, text editing and the chat-ID pattern are
  tested (jsdom for the row); desktop tests pass; typecheck clean.

### Image diff in Changes (2026-11-04)

- A changed image in the file workspace's Changes mode now shows what the engine already sends
  with `git.diff`, as the WebUI's Changes view does: the HEAD version beside the working tree's,
  or the two stacked with an opacity slider (onion skin), each with its pixel and file size. An
  added or deleted image shows its one side. Other binary or oversized files keep their notices,
  and only image data URLs are ever rendered.
- `BinaryChange.tsx` holds the branch and is imported through `DiffPreview`, so
  `FileWorkspace.tsx` shrinks (hotspot ratchet lowered to 2012) without a new import.
- Checks: tested in jsdom (both sides, sizes, onion slider, added image, notices, unsafe URL);
  desktop tests pass; typecheck clean.

### Worktree lanes and graph (2026-11-04)

- The Worktrees page draws the worktrees runs are using three ways, as the WebUI's Goal view
  does: the list with its change and merge actions (default), swim lanes in the order the engine
  handed them out (status, branch, owner, live diff stat with a magnitude bar, newest lifecycle
  note), and a branch graph with the base branch as trunk, a fork per worktree and a fold-back
  once merged. Conflicts and failures are marked in both.
- The worktree model now reads `allocatedAt` and the newest `recentActivity` entry from
  `worktree.state`. The WebUI's per-session timeline view is not ported.
- Checks: tested in jsdom through the page (default list, lane order and notes, graph forks and
  merge); worktree model tests pass; typecheck clean.

### Terminal display settings (2026-11-04)

- WrongStack settings has a "Terminal display" section with the profile preferences the WebUI's
  display tab syncs for the terminal UI: statusline mode, thinking word (one word of up to 16
  letters, numbers, underscores or hyphens; never saved empty), animation style, show model
  reasoning, the pre-refine countdown and the multi-diff summary threshold. The section says
  these do not change the desktop app's own view. The WebUI-only workbench switches (swarm panel
  placement, title animation, keyboard shortcuts) are not profile settings and are not ported.
- Checks: section keys, the engine's allowed values and the thinking-word rule are tested;
  typecheck clean.

### Per-plugin controls (2026-11-04)

- Settings > Capabilities lists every plugin in the catalog the CLI's plugin manager uses, as the
  WebUI's per-plugin controls do, with its summary, a search, an "Enabled only" filter and a
  switch. Plugins the profile decides show the engine's effective state from `pluginsEnabled`;
  the rest show the catalog default. Plugins that cannot be disabled are locked. Flipping one is
  saved with the other profile settings and takes effect in the next session.
- The desktop now depends on the workspace package `@wrongstack/plugins` for its catalog module
  (`plugin-audit-catalog`, a 25 KB data module with no imports).
- Checks: tested in jsdom (full list, decided vs default state, the saved map, locked plugins,
  filters); desktop tests pass; typecheck clean.

### Delete recorded sessions (2026-11-04)

- Session history can delete a recorded conversation, as the WebUI's session list can: "Delete…"
  on the selected record asks first ("cannot be undone"), then sends `session.delete` and reads
  the page again. It is not offered while an open desktop conversation owns the record, and the
  engine still refuses one a client shows or a run is using.
- "Delete N empty" beside "Include empty journals" removes, after asking, the empty journals on
  the current page that no open desktop conversation owns. Deletes go one by one; a refusal stops
  the batch and is shown, and the page is read again with what was removed.
- The selected-record heading moved to `HistorySelection.tsx`, which takes the page from 746 to
  732 lines (hotspot ratchet lowered). Sessions are not pinned here; another change adds that.
- Checks: tested in jsdom with a stand-in delete (confirmation, keep, owner hides delete, resume
  unchanged, empty cleanup); no recorded session was deleted for verification. Desktop tests
  pass; typecheck clean.

### Run events announced in the conversation (2026-11-04)

- A message-type comparison found engine events the WebUI announces that the desktop ignored.
  They now become conversation notices with the WebUI's wording: a provider stream warning,
  background delegation results ready, an auto-wake turn and an auto-wake held by the chain cap
  (passing notices, as corrected below), and a model switch, a written checkpoint, a cost
  that cannot be estimated (once per conversation), a persisted approval, and an MCP server that
  dropped for good or came back (a dropped server stays until dismissed).
- What the WebUI shows as a toast is a passing notice here: it appears only when it happens live,
  never when a journal is replayed, and closes by itself after eight seconds.
- Checks: wording, quiet cases, once-per-conversation, replay vs live and the self-closing notice
  are tested (jsdom for the notice list); desktop tests pass; typecheck clean.

### File tree follows changes on disk (2026-11-04)

- The file workspace reloads its tree and the git change list when the engine's project watcher
  reports `files.tree.changed`, as the WebUI's explorer does; before, both stayed as they were
  when the workspace opened until a manual refresh, so files an agent created did not appear.
  The engine already coalesces bursts (400 ms); the workspace waits a further 250 ms and skips
  the change frame that was current when it opened.
- The hook lives in `FileTreeView.tsx`; `FileWorkspace.tsx` gains the one line that calls it
  (hotspot ratchet 2013).
- Checks: tested in jsdom with fake timers (skips the opening frame, coalesces two frames,
  reports a failed reload); desktop tests pass; typecheck clean.

### WebUI slash commands in the composer (2026-11-04)

- A comparison of the two command lists found WebUI commands the desktop composer refused as
  unknown. They now work in the desktop, mostly by opening the surface that already does the job:
  - `/new` and `/terminal` (`/term`) open the new-session dialog for this project.
  - `/tools`, `/mcp`, `/doctor`, `/brain` and `/browser` (`/network`) open their settings section
    (tool access, connected tools, diagnostics, Brain policy).
  - `/goal-state` opens the goals page.
- Commands with arguments act directly and report the outcome above the composer:
  - `/doctor fix` repairs the profile configuration and says what changed and where the backup is.
  - `/brain risk <level>` sets the auto-decision ceiling; `/brain ask <question>` shows the answer.
  - `/mcp tools <server>` lists the server's tools.
  - `/browser <args>` runs the private-origin policy.
  - `/working-dir` (`/cwd`) shows the working directory, or moves it inside the project.
  - `/save` confirms the conversation is saved.
  - `/todos [clear]` shows or empties the todo list.
  - `/next` (`/enxt`) lists the suggested steps, and `/next 1,3` sends the chosen ones as one
    prompt.
  - `/export` downloads the conversation as Markdown in the WebUI export's layout.
- `/goal` follows the WebUI's routing:
  - It starts, pauses, resumes, stops, saves and loads goal runs, and sets, pauses, resumes,
    clears and refines the project mission.
  - Pause and stop act on the running goal when there is one.
  - The goals page opens to show the result, because those requests have no single reply.
  - One unknown word (for example `/goal pasue`) is refused rather than saved as the mission.
- A command can now ask for a settings section. The settings page takes the request once when it
  opens, so opening settings later from the sidebar starts where it normally does.
- The command context carries the conversation's engine state and a plain send in place of the
  separate preference and running fields; the workspace's project callback became a general
  open callback for pages, settings sections and new sessions.
- `brainAnswerText` and `configDoctorReport` are now used by the commands, so they leave the
  test-only export list.
- Checks:
  - Every new command and alias is tested, including navigation targets, engine requests and
    replies, refusals, next-step selection, the Markdown download, `/goal` routing and the
    one-time settings request (jsdom).
  - Desktop tests pass (856); typecheck clean.

### Scheduled jobs above the composer (2026-11-04)

- The WebUI shows the jobs an agent scheduled with `cron_schedule` (a top-bar count that opens a
  table, fed by `cron.snapshot`); the desktop ignored those frames.
- A conversation now shows a "Scheduled jobs" panel next to its todo list while it has jobs:
  - The summary counts active, overdue and total runs.
  - Each job shows its interval, run count, next and last run, and action.
  - Times move on by themselves every 30 seconds.
  - The panel is outlined in the danger colour when a job is overdue.
- The scheduler keeps jobs in engine memory by default. The snapshot is forgotten when the engine
  connection closes, so a restarted engine never shows jobs from its predecessor's journal.
- Checks:
  - Wording, the live panel, the moving clock and forgetting on disconnect are tested (jsdom).
  - Typecheck clean.

### Worktree history on the worktrees page (2026-11-04)

- The WebUI draws every worktree the engine allocated on one time axis, from `worktree.timeline`
  and `worktree.timeline_event`. The desktop's lanes and graph showed only the worktrees a run
  holds now, so finished ones (merged, conflicted, failed, discarded) left no trace.
- The engine state now keeps the lifecycle log:
  - The full log, sent when a client connects, replaces what is kept.
  - Each step after it is added (at most 1,000).
  - A restarted engine's empty log clears it.
- The worktrees page has a History section built on the same shared projector as the WebUI and
  the TUI monitor:
  - Outcome counts and the average merge wait.
  - A base-branch row with one dot per squash commit.
  - One lane per worktree: working, waiting to merge, merging and kept segments, plus a mark for
    how it ended.
  - A time axis that moves on only while a worktree is live.
  - Choosing a lane shows its diff stats, time per phase, whether the checkout is still on disk,
    the failed stage and error, conflicted files and every lifecycle step with the WebUI's
    wording.
- Checks:
  - Folding the log is tested (replace, add, drop unknown kinds, a restart clears it).
  - The lanes, counts, base commits and the lifecycle wording are tested (jsdom).
  - Desktop tests pass (863); typecheck clean.

### Agent identity beside the model (2026-11-04)

- The WebUI lets a conversation pick its identity (system prompt size) with each choice's token
  cost, from `system_prompt.info`. The desktop offered only the profile default in settings,
  without sizes.
- The conversation's model controls now include an identity chip:
  - It lists the engine's identities as `Label · ~N tokens`, with each hint on hover, and selects
    the one the conversation runs.
  - A change is sent the way the WebUI sends it (`prefs.update` with `systemPromptVariant`) and
    confirmed by reading the session back.
  - The server applies it to the next request and keeps it as the default for new conversations;
    the tooltip says so.
- The engine does not echo a request id on `system_prompt.info`, so the identities are asked for
  with a plain send when the conversation connects and read from the engine state.
- The chip stays hidden when the engine offers no identities. A running identity that is not in
  the list, such as a custom preset, is still shown.
- Checks:
  - Labels, the running choice, the request, the switch and the hidden case are tested (jsdom).
  - Desktop tests pass (865); typecheck clean.

### The desktop shell in the display language, first batch (2026-11-04)

- Phase 1 translated only the surfaces shared with the WebUI; the desktop's own shell stayed in
  English whatever display language the profile chose. This batch translates the chrome seen on
  every screen into the seven languages the WebUI ships (English, Turkish, German, French,
  Italian, Spanish, Brazilian Portuguese):
  - the icon rail, project list and project page names;
  - the top bar, its buttons and the preview banner;
  - the conversation's tabs and its Tools dialog;
  - the WrongStack settings navigation (section and group names, search, section picker).
- The shell's strings live in a `desktop` namespace under `apps/desktop-v2/src/locales`, on the
  same i18next instance as the surfaces, so the shell and the surfaces always switch together.
  English is bundled; each other language loads as its own small chunk when chosen. Terms
  follow the WebUI's catalogs where the WebUI already names a thing.
- The language comes from the profile as before (`Config.uiLocale`, shared with the WebUI and
  CLI), and is now remembered locally:
  - The app opens in the remembered language before any engine answers.
  - On the very first start, with nothing remembered, the profile is read once and the reader
    stops.
  - While the profile has not answered yet, the language no longer drops back to English.
- Settings field labels and descriptions, page bodies and the composer are still English; they
  are the next batches.
- Checks:
  - Every language's catalog has the same keys and placeholders as English.
  - Switching language updates the shell, the profile's language is applied and remembered,
    and a remembered language is used at start and kept until the profile answers (jsdom).
  - Desktop tests pass; typecheck clean; the frontend build emits one chunk per language.

### The composer in the display language (2026-11-04)

- The message composer now follows the display language in all seven languages:
  - the placeholder and the message box's label;
  - the options menu, its keyboard hint and the refine-before-sending switch;
  - the stop buttons and the delivery modes (Message, BTW, Queue, Stop & steer) with their
    explanations;
  - the send button, the topic-context dialog, the draft-restore prompt and the loading notice.
- BTW stays as it is in every language, as in the WebUI. The keyboard hint names each
  language's own key labels (Entrée, Invio, Intro).
- A new check reads every shell file that uses the catalog and fails on a key the English
  catalog lacks, so a mistyped key cannot render as its name. Engine message types such as
  `composer.warm` share the dotted shape and are not counted as keys.
- SessionComposer shrank to 1,055 lines (ratchet lowered); its relative imports grew by the
  translation hook (ratchet 37).
- Checks:
  - Catalog parity and the key guard pass.
  - Desktop tests pass (870); typecheck clean.

### WrongStack settings in the display language (2026-11-04)

- Every setting the field registry draws now follows the display language in all seven
  languages: its label, description, unset note, placeholder, option words and unit. The heading
  and description of every settings section follow it too, including the hand-built sections
  (providers, Brain, fleet and the rest).
- The registry stays the English source. A setting the catalog does not name yet shows the
  registry's English instead of a key.
- Option words that had only an automatic capitalised fallback now have real English labels:
  "Xhigh" became "Extra high" and "Max" became "Maximum", matching the composer's effort names.
- The settings search also matches the translated labels and descriptions, so a setting can be
  found in the language shown.
- Product and protocol names stay as they are in every language: SAGE, MCP, HQ, WrongProxy,
  AGENTS.md, Scout, Quick, BTW, YOLO.
- Checks:
  - Every registry string is in the English catalog unchanged.
  - A settings row renders its label, option and unset note in Turkish after a language switch
    (jsdom).
  - Catalog parity and the key guard pass; desktop tests pass (872); typecheck clean.

### Colour palette names restored (2026-11-04)

- Since the compact-density change (133763892) every palette button in Appearance showed the
  literal text "theme.name" and the code of its check condition instead of the palette's name,
  and every button carried the check mark. The braces around both expressions had been lost.
  Each button again shows its palette's name, and only the chosen one is checked.
- Checks: a jsdom test renders Appearance and requires every palette name, no literal
  expression text, and a single check mark on the chosen palette.

### Project workspace, project list and Appearance in the display language (2026-11-04)

- These now follow the display language in all seven languages:
  - the project workspace: its header, opening states and loading notices;
  - the project overview: Memory, Kanban and Code Atlas destinations with their counts, the
    tool links, and the sessions summary with each session's state;
  - the Projects and Activity views, where session states and kinds are named in the language;
  - the workspace opening and failure screens;
  - Appearance: mode, contrast, density, sounds, palette, display language and the connection
    line.
- Counts are written as labels ("Active memories: 12", "Tasks: 8 · boards: 2") so every
  language reads correctly without plural rules. English changed accordingly ("12 active
  memories" became "Active memories: 12").
- The loading notices of the lazily opened pages share one "Opening {page}…" string with the
  page's own name.
- The display language note no longer says the rest of the desktop is in English; it says that
  some project pages still are.
- Checks:
  - The project list and activity render their counts, states, kinds and exit codes in English
    and then in Turkish (jsdom).
  - Catalog parity and the key guard pass; desktop tests pass; typecheck clean.

### Conversation cards in the display language (2026-11-04)

- These now follow the display language in all seven languages:
  - tool approval requests: risk, decision window, command, proposed edit, arguments,
    remembered scope, hints and the four decisions;
  - questions the agent asks: tabs, optional and recommended marks, own answers, delegating,
    cancel and submit;
  - the todo list with its states and actions;
  - the failed-run card with Continue and its countdown;
  - the running and finished turn lines (tool calls, iterations, tokens, cache share);
  - message actions (edit, ask again, formatted/source, copy), code block and tool output copy and
    save, conversation notice controls and suggested next steps.
- English is unchanged, so the native smoke scripts that look for "Allow once", "Run activity" or
  "Cancel request" keep matching.
- The slash command's todo summary stays in English with the other command notices.
- The catalog check compares placeholders as a set: word order differs between languages
  (Turkish says "2 işin 1 tanesi bitti" for "1 of 2 done").
- Checks:
  - The approval card, finished-turn line, next steps and todo list render in English and then in
    Turkish.
  - Catalog parity and the key guard pass; desktop tests pass (875); typecheck clean.

### Run activity, tool input, fallback, scheduled jobs, waiting room and diffs in the display language (2026-11-04)

- These now follow the display language in all seven languages:
  - run activity: filters, entry states, input, progress, output, files, SAGE evidence;
  - tool input: replaced occurrences, more lines, working directory, search, find and replace;
  - the model fallback countdown with Switch now and the other candidates;
  - scheduled jobs: summary, states, interval, runs, next and last run, the concurrency limit and
    the `cron_schedule` hint;
  - the provider waiting room: pair states, counts, error history, clear and release, calendar
    blackouts and the note;
  - diff previews: toolbar, unified and side-by-side views, unchanged lines and line review.
- The scheduled jobs helpers take the panel's words and keep English as the default, so the
  slash command and their unit tests read as before.
- Fallback keys use `modelFallback.*` and run activity keys `runLog.*`, because the engine's
  message types already use `fallback.*` and `run.*`.
- Checks:
  - The fallback countdown, scheduled jobs, a grep input and a diff preview render in English and
    then in Turkish.
  - Catalog parity and the key guard pass; desktop tests pass (875); typecheck clean.

### Composer controls, attachments, hunts and BTW receipts in the display language (2026-11-04)

- These now follow the display language in all seven languages:
  - the session model controls: model chip, reasoning effort with the project's level, reasoning
    mode, keeping reasoning, agent identity with its prompt size, the leader's effort and the
    confirmation errors;
  - attachments: the draft tray, drop hint, limits, message attachments and the preview dialog;
  - hunts: the starting notice, the paused bar, Continue and End hunt, and the round card;
  - BTW receipts with their read states.
- Effort levels reuse the settings' option names, so "Extra high" reads the same in the
  composer and in Settings.
- The effort model now reports the project's and the leader's effort as values; the component
  words them. The identity label takes the language's token wording and keeps English as its
  default. Hunt mode names stay as their product names.
- Checks:
  - The model controls, the attachment tray and the hunt round card render in English and then in
    Turkish.
  - Catalog parity and the key guard pass; desktop tests pass (875); typecheck clean.

### File workspace in the display language (2026-11-04)

- The file workspace now follows the display language in all seven languages:
  - the header, file search, content search, history, new file and folder, commit, refresh and
    the ignored-files toggle;
  - local drafts and the draft conflict dialog;
  - the explorer and source control lists, with working tree and staged groups;
  - open file tabs and the document toolbar: edit, stage, reference, quote, save, file actions,
    merge conflicts and hunk review;
  - the folder view: breadcrumbs, selection, sorting, bulk actions, columns, paging and the
    empty states;
  - the context menu and the file action dialog;
  - the notices and errors the workspace raises itself (saving, copying folders, moving, commits,
    drafts).
- Keys use `fileView.*`, because the engine's message types already use `files.*`.
- English is unchanged, so the native file scenario keeps its labels.
- The file browser dialogs, content search, evidence drawer and tree view follow in the next batch.
- FileWorkspace shrank from 2013 to 2010 lines and imports one more module; the hotspot ratchet is
  updated to match.
- Checks:
  - The workspace header, search and changes view render in English and then in Turkish (jsdom).
  - Catalog parity and the key guard pass; desktop tests pass; typecheck clean.

### Find bars, draft merge, bulk file actions and content search in the display language (2026-11-04)

- These now follow the display language in all seven languages:
  - find and replace in the editor, and find in read-only source and in the conversation, with
    their match counts;
  - merging a stored draft change by change;
  - the bulk move, copy, rename and delete dialog;
  - project content search with its limits, omissions and results;
  - the file tree and file menu labels.
- The find bar's scope is now `'source' | 'conversation'` instead of an object of English words,
  so each language words the count in its own order ("2 satırda 2 eşleşme").
- English is unchanged ("2 matches on 2 lines", "1 matches" as before), so the native file
  scenarios keep matching.
- The bulk summary after a run and rename problems still come from the file model in English.
- Checks:
  - The find counts for source and conversation, the find-and-replace bar and the draft merge
    render in English and then in Turkish (jsdom).
  - Catalog parity and the key guard pass; desktop tests pass; typecheck clean.

### Git review, history and file details in the display language (2026-11-04)

- These now follow the display language in all seven languages:
  - image changes and binary files in the Changes view;
  - staging individual hunks and lines, including the file mode note;
  - resolving a merge conflict: sides, deletion, merged result, related paths and the discard
    question;
  - review notes with their replies;
  - repository history: refs, commit list, commit details, changed files and committed diffs;
  - the file details drawer: overview, changes, structure, memory and activity.
- `modeChangeNote` takes the language's wording and keeps English as its default.
- English is unchanged, so the native file scenarios ("Common base content", "Keep editing
  merge", "Discard the unsaved merge draft?") keep matching. The file workspace and everything it
  opens now follows the display language.
- Checks:
  - The binary change card renders in English and then in Turkish, beside the find bars and draft
    merge.
  - Catalog parity and the key guard pass; desktop tests pass (877); typecheck clean.

### Agent roster in the display language (2026-11-04)

- The project agent roster now follows the display language in all seven languages:
  - the catalog, filters and role cards;
  - identity and runtime, with the resolved runtime, budgets, model policy and availability days;
  - learning and evidence: metrics, lift, teaching, capture, overlap, directives and retired
    directives;
  - the skill layer;
  - the prepared instruction, the create-role dialog, the confirmation dialogs and every notice
    the page raises.
- Budget labels use `roster.budget.<field>` with the model's English label as the default, and
  automatic optimization reasons map the engine's reason ids to keys; unknown ids are shown as
  the engine sent them.
- The page grew from 1559 to 1581 lines because worded counts became interpolated calls; the
  hotspot ratchet is updated to match.
- Checks:
  - The roster's loading view renders in English and then in Turkish (jsdom).
  - Catalog parity and the key guard pass; desktop tests pass; typecheck clean.

### Roster runtime editor, role documents, knowledge checklist and inheritance map in the display language (2026-11-04)

- Everything the agent roster opens now follows the display language in all seven languages:
  - the runtime policy editor: model and checkout, budgets, model policy, availability with
    weekdays, the tool, skill and capability lists, draft recovery and the leave dialog;
  - role documents (identity, learned directives, consolidated knowledge, skill addenda) with
    their drafts, conflicts and saving;
  - the knowledge checklist;
  - the inheritance map.
- The list overrides take a kind (tools, skills, capabilities) instead of an English label, so
  "Override inherited tool grants" is worded per language instead of lowercasing a label.
- RosterRuntimeEditor grew by two lines and imports one more module; its hotspot ratchet is
  updated to match.
- Checks:
  - The knowledge checklist renders in English and then in Turkish beside the roster (jsdom).
  - Catalog parity and the key guard pass; desktop tests pass (878); typecheck clean.

### Requirements page in the display language (2026-11-04)

- The requirements page now follows the display language in all seven languages:
  - the list, search and status filter;
  - the new-requirement form with its draft recovery and version choice;
  - the record view with its questions, answers, submit, cancel and archive steps and its change
    history;
  - the request summary and the record draft notice.
- Request types, priorities, statuses, question states and history actions are named per language.
  An unknown value from the engine still shows as before, with underscores turned into spaces.
- English text is unchanged, so the native requirement scenarios keep matching.
- ProjectRequirements imports one more module and shrank by five lines; its hotspot ratchet is
  updated to match.
- Checks:
  - The page and its summary render in English and then in Turkish (jsdom).
  - Catalog parity and the key guard pass; desktop tests pass (879); typecheck clean.

### Requirement resources, evidence and suggestions in the display language (2026-11-04)

- The supporting-resource parts of the requirements page now follow the display language in all
  seven languages:
  - the resource editor on the new-requirement form;
  - the "Add supporting resource" form on a recorded requirement;
  - the evidence view with its resources, recorded suggestions with accept and reject, and where
    each field came from.
- Attachment and resource kinds, suggestion kinds and statuses, field names and field sources are
  named per language. A value the catalog does not know still shows the engine's own word.
- The "Add supporting resource" kind list now spells out "Pull request" like the new-requirement
  form already did; the option value is still `pr`.
- Checks:
  - The evidence view renders in English and then in Turkish beside the page (jsdom).
  - Catalog parity and the key guard pass; desktop tests pass (879); typecheck clean.

### Automation workspace in the display language (2026-11-04)

- The automation page now follows the display language in all seven languages:
  - the toolbar, worker state and draft status line;
  - the job list with schedules, and recent runs with their status, trigger, compare, cancel and
    inspect;
  - the job editor with its fields, schedule, verification, preview and actions;
  - the delete, model and reload dialogs, and the notice when another window saved different
    drafts.
- Run statuses and triggers are named per language; a value the catalog does not know still shows
  the engine's own word.
- English text is unchanged, so the native automation scenarios keep matching.
- The templates, configuration, environment editor, run inspector and run comparison follow in the
  next changes.
- AutomationWorkspace grew by 17 lines and imports two more modules; its hotspot ratchet is updated
  to match.
- Checks:
  - The workspace renders in English and then in Turkish (jsdom).
  - Catalog parity and the key guard pass; desktop tests pass (880); typecheck clean.

### Automation templates and job configuration in the display language (2026-11-04)

- The template picker and its review dialog, the reusable-environment summary, credential
  references and the GitHub event trigger with its filters now follow the display language in all
  seven languages.
- Template names, prompts and setup requirements still come from the shared template catalog in
  English.
- Field ids inside labels such as "Credential 1 envName" stay as they are, so the native automation
  scenario keeps finding them.
- Checks:
  - The workspace test now also checks the templates, environment, credentials and GitHub sections
    in English and then in Turkish (jsdom).
  - Catalog parity and the key guard pass; desktop tests pass (880); typecheck clean.

### Automation run evidence and run comparison in the display language (2026-11-04)

- The run inspector now follows the display language in all seven languages: its metrics, agent
  result, changed files, recorded evidence buttons and loading, the independent-check report and the
  environment receipt.
- The run comparison names its facts, columns and changed-file lists per language. Run statuses,
  triggers and verification statuses inside the table are named per language too.
- `runFacts` gives each fact a stable id and takes optional words for "Not recorded" and
  "+ (list truncated)"; English stays the default, so its existing test is unchanged.
- The table of evidence file names moved to `automation-evidence.ts`, so file names such as
  `output.log` are not mistaken for catalog keys.
- The publication panel inside the inspector follows in the next change.
- Checks:
  - The comparison and the inspector render in English and then in Turkish (jsdom).
  - A new unit test covers fact ids and translated missing values.
  - Catalog parity and the key guard pass; desktop tests pass (882); typecheck clean.

### Automation pull request panel in the display language (2026-11-04)

- The pull request workflow inside the run inspector now follows the display language in all seven
  languages: the eligibility note, the plan with its evidence and identity, the publish and update
  confirmations, observed CI with its follow-up confirmation, and the form that prepares a plan.
- Observed CI statuses are named per language; check names and GitHub conclusions are shown as
  GitHub reports them.
- Checks:
  - The inspector test now also checks the panel heading, button and label in English and then in
    Turkish (jsdom).
  - Catalog parity and the key guard pass; desktop tests pass (882); typecheck clean.

### Automation environment editor in the display language (2026-11-04)

- The reusable environment editor now follows the display language in all seven languages: profile
  fields, setup commands, service containers, package caches, local preview ports, import and
  export, the restored and older-draft notices, and the leave confirmation.
- Field ids inside labels such as "Service 1 name" stay as they are, so the native automation
  scenario keeps finding them.
- This completes the automation page: workspace, templates and configuration, run inspector and
  comparison, pull request panel and environment editor.
- Checks:
  - The editor renders in English and then in Turkish (jsdom).
  - Catalog parity and the key guard pass; desktop tests pass (883); typecheck clean.

### Goals page in the display language (2026-11-04)

- The goals page now follows the display language in all seven languages:
  - the catalog with its search, progress lines and empty states;
  - the new-goal form with feasibility assessment, options and limits;
  - the goal detail with its controls, resume limits, stop confirmation, metrics, phases and tasks;
  - the task inspector with status change, retry, assignment and move.
- Goal, phase, task and verification statuses and priorities are named per language; a value the
  catalog does not know still shows the engine's own word.
- The waiting notice after each request is worded per language. The refresh notice is now cleared
  by a flag instead of matching its English text.
- The budget line and limit errors take optional words, with English as the default, so the
  existing budget test is unchanged.
- The mission panel, revert and phase verification follow in the next change.
- ProjectGoals grew by 46 lines and imports one more module; its hotspot ratchet is updated to
  match.
- Checks:
  - The goals catalog renders in English and then in Turkish (jsdom).
  - A new unit test covers the budget words.
  - Catalog parity and the key guard pass; desktop tests pass (885); typecheck clean.

### Project mission, goal revert and phase verification in the display language (2026-11-04)

- The persistent mission panel, the goal revert control and the phase verification details now
  follow the display language in all seven languages, which completes the goals page.
- Mission states, verification verdicts and integration states are named per language; an unknown
  mission state still shows the engine's own word.
- `goalRevertOutcome` takes optional words with English as the default. The revert control keeps
  the engine's reply and words it at render, so the outcome follows a language change.
- English text is unchanged, so the native goals scenario keeps matching.
- Checks:
  - The mission panel, phase verification and revert control render in English and then in
    Turkish (jsdom).
  - A new unit test covers the revert words.
  - Catalog parity and the key guard pass; desktop tests pass (886); typecheck clean.

### Model catalog settings in the display language (2026-11-04)

- The model catalog page now follows the display language in all seven languages: the profile
  check, provider choice and toolbar, the model list, the detail view with limits, prices, saved
  advanced behavior and capabilities, the remove confirmation and the definition editor.
- Field, limit, price and capability labels still come from the tables in
  `model-catalog-editor.ts`; the page names them per language and falls back to the table's
  English label. English labels, including "Model display name" style editor labels, are unchanged.
- Errors raised by `buildModelDefinition` and the profile check are still English; the price
  tiers, advanced fields, registry search and draft notices follow in the next changes.
- ModelCatalogSettings grew by 14 lines and imports two more modules; its hotspot ratchet is
  updated to match.
- The page test now settles replies that resolve during the first render before reading the page.
- Checks:
  - The catalog renders in English and then in Turkish once the profile engine identifies itself
    (jsdom).
  - Catalog parity and the key guard pass; desktop tests pass (887); typecheck clean.

### Model advanced fields and price tiers in the display language (2026-11-04)

- The model editor's advanced behavior section and its context price tiers now follow the display
  language in all seven languages: reasoning policy and controls, replay, lifecycle, connection
  override, the tier editor, saved tiers and the legacy over-200k schedule.
- Reasoning modes are named per language. Effort levels (`low`, `high`, ...) stay as the provider
  vocabulary they are.
- Price labels still come from `tierPriceFields`; the editor names them per language and falls back
  to the table's English label. English labels such as "Price tier 1 input price" are unchanged.
- Checks:
  - Both sections render in English and then in Turkish beside the catalog (jsdom).
  - Catalog parity and the key guard pass; desktop tests pass (887); typecheck clean.

### Model registry search and model drafts in the display language (2026-11-04)

- The model registry search, the model draft recovery notice and its draft summary, the earlier
  unassigned draft notice and the saved model drafts dialog now follow the display language in all
  seven languages, which completes the model catalog settings.
- Draft standings and their explanations are named per language; `standingLabel` and
  `standingDetail` stay the English source and fallback, so the native model-profile scenario still
  finds "Connection removed", "Another profile" and "This profile".
- The draft summary reuses the catalog, advanced-field and price-tier names of the editor.
- Checks:
  - The registry search, saved drafts button and draft summary render in English and then in
    Turkish beside the editor sections (jsdom).
  - Catalog parity and the key guard pass; desktop tests pass (887); typecheck clean.

### Chimera reviews in the display language (2026-11-04)

- The Chimera reviews page and its findings now follow the display language in all seven
  languages: filters, the report catalog, report facts and transitions, evidence checks, findings
  with their filters and actions, the activity journal, review notes with their draft conflict, the
  follow-up and the decision dialog.
- Report lifecycles, finding statuses, severities, sources, verification states, actor kinds and
  outcomes are named per language; a value the catalog does not know still reads as `reviewLabel`
  shows it. The key group is `reviews`, because the page quotes `chimera.*` engine messages.
- The follow-up text placed into a conversation draft stays English: it is an instruction for the
  agent.
- Filter options now carry their engine value explicitly, so the shown label can change language
  without changing what is filtered.
- ProjectChimera grew by three lines and imports one more module; its hotspot ratchet is updated
  to match.
- Checks:
  - The page and a finding render in English and then in Turkish (jsdom).
  - Catalog parity and the key guard pass; desktop tests pass (888); typecheck clean.

### Skill library in the display language (2026-11-04)

- The skill library (project and profile) and its draft notice now follow the display language in
  all seven languages: the toolbar, summary, catalog with search and source filter, the reader and
  editor, source and provenance, related files, references, the create, install, uninstall and
  leave dialogs, and the draft conflict and earlier-edits notices.
- Skill sources are named per language; `skillSource` stays the English source and fallback. The
  key group is `skillLib`, because the library quotes `skills.*` engine messages.
- `skillUpdateSummary` takes optional words, with English as the default.
- SkillLibrary grew by 14 lines and imports two more modules; its hotspot ratchet is updated to
  match.
- Checks:
  - The project library renders in English and then in Turkish (jsdom).
  - A new unit test covers the update summary words.
  - Catalog parity and the key guard pass; desktop tests pass (890); typecheck clean.

### Design Studio in the display language (2026-11-04)

- The Design Studio, its theme preview and its edit draft notice now follow the display language
  in all seven languages: the heading, the unsaved-edit notices, the gallery search and count, the
  kit details, the use and reset confirmations, project colors, shape and rhythm, the theme output
  and its confirmation, contrast observations, the implementation guide and the design
  verification summary. The theme preview sample text is translated too.
- The key group is `designStudio`, because the page quotes `design.*` engine messages.
- Tuning choices are named per language with the engine value as the fallback; their options now
  carry an explicit value, so a translated label never changes what is sent.
- Accessible field names keep the English token words the native scenarios address
  (`Design light primary`, `Design radius`); other languages name the theme and color in words.
- ProjectDesignStudio grew by 5 lines and imports one more module; its hotspot ratchet is updated
  to match.
- Checks:
  - The design studio renders a kit in English and then in Turkish (jsdom).
  - Catalog parity and the key guard pass; desktop tests pass (891); typecheck clean.

### Project mailbox in the display language (2026-11-04)

- The project mailbox, its composer and its draft status now follow the display language in all
  seven languages: the heading, the actor, status and window controls, the scope note, the thread
  list, the conversation with its tags, audience, receipts and references, the message actions and
  removal confirmation, registered agents, retention and maintenance with its thresholds and
  confirmations, the composer fields and confirmations, and the other-window, retry, loading and
  restored draft notices.
- The key group is `mailboxPage`, because the page quotes `mailbox.*` engine messages.
- Message types and priorities are named per language with the engine value as the fallback;
  English shows them as sent. The composer options now carry an explicit value, so a translated
  label never changes what is sent.
- `mailboxDuration` takes optional words for its invalid-hours error, with English as the default.
- Still English by design: the `Re:` subject prefix of a reply, engine errors, and the two errors
  the draft store throws itself.
- ProjectMailbox grew by 11 lines and imports one more module; its hotspot ratchet is updated to
  match.
- Checks:
  - A new jsdom test renders the mailbox with an opened conversation, and the composer, in English
    and then in Turkish.
  - A new unit test covers the duration words.
  - Catalog parity and the key guard pass; desktop tests pass (894); typecheck clean.

### Dead code in the display language (2026-11-04)

- The dead-code workspace, its change preview and its execution result now follow the display
  language in all seven languages: the heading, scan controls, progress and replies, statistics,
  scope line, filters, selection, findings, the apply confirmation, the agent hand-off, the empty
  state, recovery backups with the restore confirmation, the exact-change preview and the cleanup
  result.
- Finding categories, confidence levels, fix actions and change actions are named per language
  through `useDeadCodeLabel`, with `deadCodeLabel` as the fallback for values the catalog does not
  know (symbol kinds such as `function` keep their code names).
- `deadCodeRestoreOutcome` takes optional words, with English as the default.
- Still English by design: the request handed to an agent (`deadCodeRequest`) and engine reasons.
- Checks:
  - A new jsdom test scans a project and renders the findings and backups in English and then in
    Turkish.
  - A new unit test covers the restore outcome words.
  - Catalog parity and the key guard pass; desktop tests pass (896); typecheck clean.

### Chronicle in the display language (2026-11-04)

- The project Chronicle, its insights and its prompt manifest now follow the display language in
  all seven languages: the heading, metrics, filters, the timeline and lineage views with their
  export notices, the event inspector with its facts and identities, journal health, provider,
  task and file insights, and the manifest tables.
- The key group is `chronicleView`, because these files quote `chronicle.*` engine messages.
- Event outcomes are named per language with the engine value as the fallback. The insight view
  buttons keep their lowercase English names (`providers`, `tasks`, `files`), which the native
  insights scenario addresses.
- The filter labels now read "Event type", "Outcome", "Provider", "Model" and "Agent" in English
  instead of the derived "event Type" and "provider". Their accessible names are unchanged
  (`Chronicle eventType` and so on).
- `chronicleQuery` takes optional words for its two date errors, with English as the default.
- Still English by design: the exported Markdown and JSONL documents, engine messages, event
  titles taken from recorded evidence, and symbol and provider identifiers.
- ProjectChronicle grew by 17 lines and imports one more module; its hotspot ratchet is updated
  to match.
- Checks:
  - The jsdom test opens a Chronicle event in English and then in Turkish.
  - A new unit test covers the date error words.
  - Catalog parity and the key guard pass; desktop tests pass (897); typecheck clean.

### Session history and recovery in the display language (2026-11-04)

- Session history and recovery, the rewound prompt and the recovery records now follow the
  display language in all seven languages: the heading, rewind and redo results, the session
  identity and metrics, prompt checkpoints with redo and retry, the journal, tool footprint and
  file activity, the rewind confirmation, and the recovery operations list.
- Operation and outcome names in the recovery records use `RECOVERY_OPERATION_LABELS` and
  `RECOVERY_OUTCOME_LABELS` as the English source and fallback.
- `recoveryDate` takes an optional missing-time word and `retryPlan` optional words for its three
  reasons, both with English as the default. The other pages that call `recoveryDate` keep the
  English word until they are translated.
- Retry notes are written to the recovery records in the language shown when the retry ran.
- Still English by design: engine messages, recorded event labels and event type names.
- Checks:
  - A new jsdom test renders history and recovery with a checkpoint in English and then in
    Turkish.
  - The recovery model test covers the new words.
  - Catalog parity and the key guard pass; desktop tests pass (898); typecheck clean.

### Provider settings in the display language (2026-11-04)

- The provider settings page now follows the display language in all seven languages: the
  heading, the default model form, saved connections with their keys, the delete and remove
  confirmations, and the add-a-connection form for provider keys and custom endpoints.
- The key group is `providerSettings`, because the page quotes `providers.*`, `provider.*`,
  `model.*` and `key.*` engine messages.
- `buildProviderSave` takes optional words for its five validation errors, with English as the
  default.
- Not yet translated: the sign-in, connection test, wiring and cloud routing sections inside each
  saved connection. They follow in the next change.
- Still English by design: engine replies, provider and model names, and provider families.
- Checks:
  - A new jsdom test renders provider settings in English and then in Turkish.
  - A new unit test covers the validation words.
  - Catalog parity and the key guard pass; desktop tests pass (900); typecheck clean.

### Provider sign-in and connection sections in the display language (2026-11-04)

- The sections inside provider settings now follow the display language in all seven languages:
  subscription sign-in with its progress, device code, callback and review dialog; the endpoint
  check; a connection's models and endpoint; and its cloud routing.
- Sign-in phases and endpoint check results are named per language; `STATUS_TEXT` and
  `FIELD_LABELS` stay the English source and fallback.
- `oauthAliasIssue` and `probeOutcome` take optional words, with English as the default.
- Still English by design: service names and guidance supplied by the engine, engine replies, and
  the cloud settings validation messages from the shared contracts package.
- Checks:
  - The settings jsdom test now also covers the sign-in section and renders a saved Vertex
    connection's check, models and cloud routing in English and then in Turkish.
  - The OAuth model test covers the alias words.
  - Catalog parity and the key guard pass; desktop tests pass (901); typecheck clean.

### Session processes in the display language (2026-11-04)

- Session processes and their preview links now follow the display language in all seven
  languages: the heading, summary counts, search, selection bar, the process list, recently
  ended processes, the output panel, and the single and batch termination dialogs.
- Process states are named per language with the engine value as the fallback.
- `endLabel` and `batchTerminationSummary` take optional words, with English as the default.
  Durations keep their short unit names (`s`, `min`, `h`).
- Still English by design: commands, tool names, signals, engine replies and output lines.
- Checks:
  - The session pages jsdom test now also renders a running background process in English and
    then in Turkish.
  - The reported-end test covers the end words.
  - Catalog parity and the key guard pass; desktop tests pass (902); typecheck clean.

### Project SDD in the display language (2026-11-04)

- Project SDD, its run options, board activity feed, dependency graph and project maintenance now
  follow the display language in all seven languages: navigation, the interview and its actions,
  the specification list and task graph, project runs and the current board, worker options,
  activity entries with their ages, and the maintenance confirmations and results.
- The key group is `sddView`, because the page quotes `sdd.*` and `specs.*` engine messages.
- Phases, statuses and priorities are named per language with the engine value (underscores read
  as spaces) as the fallback; `FEED_WORDS` and the maintenance titles stay the English source.
- The "requested" line of a board action used to be cleared by matching its English text. It is
  now cleared by remembering that the last request was a board action, so it works in every
  language.
- Not yet translated: the selected task's details beside the board. They follow in the next
  change.
- Still English by design: interview questions and answers, specification and task text, engine
  replies, and task titles inside the dependency graph.
- ProjectSdd grew by 22 lines and imports one more module; its hotspot ratchet is updated to
  match.
- Checks:
  - A new jsdom test renders the interview start and a running board with its activity feed and
    maintenance section in English and then in Turkish.
  - Catalog parity and the key guard pass; desktop tests pass (903); typecheck clean.

### SDD task details in the display language (2026-11-04)

- The selected task beside the SDD board now follows the display language in all seven
  languages: its metadata, dependencies and dependents, the run controls with their
  confirmations, the assignment, model, fallback, verification and split forms with their
  placeholders, and the task activity.
- Keys live under `sddView.taskDetail`; statuses, priorities and activity kinds reuse the
  `sddView` value and feed names, with the engine value as the fallback.
- The waiting line of a task action now names the action in the display language.
- Still English by design: task titles, descriptions, activity text and engine replies.
- Checks:
  - A new jsdom test renders a running board's in-progress task with its controls in English and
    then in Turkish.
  - Catalog parity and the key guard pass; desktop tests pass (904); typecheck clean.

### Session history catalog in the display language (2026-11-04)

- Project session history now follows the display language in all seven languages: the heading,
  summary search and filters, page size and page controls, the catalog status line, catalog rows
  with their outcome, the empty reader, the selected conversation's heading and actions, the
  empty-journal cleanup, and the rename, reuse and resume dialogs.
- The key group is `historyView`, because the page quotes `session.*` and `sessions.*` engine
  messages.
- Untitled conversations, including the title a resumed or copied conversation opens with, are
  named in the display language; `historyTitle` keeps English as its default.
- The history view store now records which failure its message describes (`errorKind`), and
  `readHistoryPage` takes its two error texts from the caller, so both appear in the display
  language while their English text stays the default.
- Not yet translated: the conversation reader, the cross-conversation search and the usage and
  side-effect summaries. They follow in the next change.
- Still English by design: recorded titles, prompts and engine replies.
- ProjectSessionHistory grew by 8 lines and imports one more module; its hotspot ratchet is
  updated to match.
- Checks:
  - A new jsdom test renders the catalog and a selected conversation in English and then in
    Turkish.
  - Catalog parity and the key guard pass; desktop tests pass (905); typecheck clean.

### History search and usage summaries in the display language (2026-11-04)

- The session history page's cross-conversation search, recorded usage and recorded side effects
  now follow the display language in all seven languages: controls and help text, the search
  status and progress line, result headers, role labels and match links, the usage and
  side-effect status lines, table headings, and the errors shown when an engine cannot answer.
- Keys live under `historyView.contentSearch`, `historyView.usage` and `historyView.effects`.
- The search status is now kept as a code (`reading`, `searching`, `complete`, `truncated`,
  `incomplete`, `stopped`) and worded at render time. The "no matches" state used to compare
  against the English "Search complete." text; it now checks the code, so it works in every
  language.
- The usage summary asks each catalog through a small local `request` helper, so each engine
  message type is written directly in the call that sends it.
- Still English by design: conversation titles, excerpts, tool names, risk names, journal errors
  and numbers, which keep the system number format.
- Not yet translated: the conversation reader. It follows in the next change.
- Checks:
  - The history jsdom test now also runs the usage and side-effect summaries and a content
    search (with and without a match) in English and then in Turkish.
  - Catalog parity and the key guard pass; desktop tests pass (906); typecheck clean.

### History conversation reader in the display language (2026-11-04)

- The recorded conversation reader on the session history page now follows the display language
  in all seven languages: the heading and transcript search, message headers and counts, text
  blocks with their copy, reuse and paging actions, recorded reasoning, tool requests and results,
  PDF and image attachments, more-blocks paging, and the session summary with its statistics,
  outcome, event timeline, tool breakdown and file changes.
- Keys live under `historyView.transcript`, `historyView.block`, `historyView.image` and
  `historyView.inspect`; message roles reuse the search role names.
- Roles, outcomes and file operations are named per language with the engine value as the
  fallback. The session summary's statistics are now identified by id rather than by their
  English label, and its fixed English operation table is replaced by catalog keys.
- Session history is now fully translated.
- Still English by design: recorded message text, tool names and inputs, event labels, file paths
  and engine replies.
- Checks:
  - The history jsdom test now also renders a recorded exchange covering every block kind, and
    the opened session summary, in English and then in Turkish.
  - Catalog parity and the key guard pass; desktop tests pass (907); typecheck clean.

### Agent model plan in the display language (2026-11-04)

- The session agent model plan now follows the display language in all seven languages: the
  dialog heading and intro, the subagent, companion and chat-model policy line, the plan switches
  and their help, parallel lanes with the lane-removal confirmation, role overrides with their
  validation, each lane's or role's label, model source, tier or profile and reasoning overrides,
  the unsaved-edit and saved-draft prompts, the footer, and the model picker's title and help.
- The key group is `agentPlan`. Lane and role names ("Lane 1", "Role reviewer") are translated,
  and the accessible names built from them follow, so English stays "Lane 1 label",
  "Lane 1 reasoning effort" and so on.
- Reasoning efforts reuse the composer's `options.*` names with the English effort name as the
  fallback. Reasoning modes are named per language; English keeps the engine words (auto, on,
  off).
- Not yet translated: the shared profile model picker opened from the plan. It is used by five
  surfaces and follows in its own change.
- Still English by design: role identifiers, tier and profile names, provider and model ids, and
  engine replies.
- Checks:
  - A new jsdom test renders a plan with a tier lane and a pinned role in English and then in
    Turkish.
  - Catalog parity and the key guard pass; desktop tests pass (908); typecheck clean.

### Live fleet in the display language (2026-11-04)

- The project live fleet now follows the display language in all seven languages: the heading,
  runtime and agent metrics, polling note, search, map and list toggles, empty and loading
  states, the map caption and node labels, runtime list rows, the detail panel, the instruction
  and interruption review with its delivery kinds and priorities, the broadcast form and its
  summary, recent session activity, and the registry validation errors.
- The key group is `liveFleet`. Runtime and agent statuses are named per language with the
  engine value as the fallback; English keeps the engine words (active, running, waiting_user).
- `broadcastSummary` and `projectFleet` take their wording from the caller and keep English as
  the default. The page reads the registry through a ref to `t`, so a language change does not
  restart polling.
- Still English by design: what is sent to the engine (the default interruption reason, the
  broadcast subject, sender and message types), session and agent ids and names, tool names and
  journal text.
- Checks:
  - A new jsdom test opens the runtime list, selects an agent, reads its session activity, opens
    the broadcast form and the instruction review, in English and then in Turkish.
  - Catalog parity and the key guard pass; desktop tests pass (909); typecheck clean.

### Integration settings in the display language (2026-11-04)

- The connected-tools settings now follow the display language in all seven languages: the
  heading and intro, each MCP connection card with its status, endpoint fallback, tool count,
  server-reported tool hints and card actions, the remove confirmation, the empty state, the
  loading notes for the editor and content browser, and the add-connection dialog with the
  recommended-server picker.
- The key group is `integrations`, because the page quotes `mcp.*` engine messages. Connection
  statuses (stopped, connecting, connected, sleeping, discovering, error) are named per language
  with the engine value as the fallback; the pause/wake choice still reads the engine value.
- Not yet translated: the MCP authorization panel, the connection editor and the content browser
  opened from a card. They follow in their own changes.
- Still English by design: server names, descriptions and tool descriptions reported by servers
  or the recommended list, engine replies, and example placeholders (project-docs, bun, URLs).
- Checks:
  - A new jsdom test renders a connected server card and opens the add dialog, in English and
    then in Turkish.
  - Catalog parity and the key guard pass; desktop tests pass (910); typecheck clean.

### Brain models and council editor in the display language (2026-11-04)

- The Brain models and council editor now follows the display language in all seven languages:
  the decision model pool and its strategy, council voting seats with their decision lens, vote
  weight and veto, seat defaults with their lens and veto notes, the council judge, each model
  reference's saved-model, provider and model fields, and the move and remove actions.
- The key group is `brainTargets`. Row names ("Brain pool model 1", "Brain voter 1") are
  translated and the accessible names built from them follow, so English keeps
  "Brain pool model 1 saved model", "Move Brain pool model 1 up" and so on. Turkish puts the
  action first ("Yukarı taşı: …") so no case suffix has to be attached to a name.
- The saved-catalog notice is read through a ref to `t`, so a language change does not reread
  the saved model catalogs.
- Not yet translated: the Brain policy settings page that hosts this editor. It follows in the
  next change.
- Still English by design: lens ids and the built-in rotation's lens names (executor, skeptic,
  auditor), lens names and descriptions from the engine's catalog, provider and model ids.
- Checks:
  - A new jsdom test renders a pool model, a voter using a catalog lens, an empty seat default
    and an empty judge, in English and then in Turkish.
  - Catalog parity and the key guard pass; desktop tests pass (911); typecheck clean.

### Brain policy page in the display language (2026-11-04)

- The Brain policy page now follows the display language in all seven languages: the heading,
  intro and scope note, the cache and council facts, the deterministic rules card, section
  navigation, all seven setting groups with their 51 fields, help texts and option names, the
  monitor reset notes and buttons, the save bar, and the save, verification and validation
  messages.
- The key group is `brainPolicy`, because the page quotes `brain.*` engine messages. The field
  tables in `brain-policy-model.ts` and `brain-monitor-fields.ts` stay the English source; the
  page words each field through `brainPolicy.field.<key>.label|help` with the source text as
  the fallback, and option values through `brainPolicy.option.*` (English keeps the engine value
  with hyphens read as spaces).
- Groups gained an `id` (risk, heuristics, quality, cache, monitor, council, ledger); the monitor
  reset block used to be found by the English title "Runtime monitor" and now uses the id.
- `brainPatch`, `brainSnapshot` and `brainMonitorResetPatch` take their wording from the caller
  and keep English as the default, so their unit tests and messages outside the page are
  unchanged.
- One unreachable message differs in English on the page: an invalid select value now reads
  "Choose a valid option for …" instead of lowercasing the field name, which does not work in
  every language. The page's selects only offer valid values.
- Not yet translated: the decision evidence panel below the form and the Brain model-pool
  validation messages. They follow in the next change.
- Still English by design: rule ids and actions, dropped-rule reasons and engine replies.
- Checks:
  - The Brain settings jsdom test now also renders the policy page with cache counts, an active
    council, a rule and a dropped rule, in English and then in Turkish.
  - A check run against the catalog confirmed every one of the 51 fields, all option values and
    all seven groups have English text identical to the model source.
  - Catalog parity and the key guard pass; desktop tests pass (912); typecheck clean.

### Brain decision evidence in the display language (2026-11-04)

- The decision evidence panel under the Brain policy form now follows the display language in all
  seven languages: the configured and resolved model pool, configured voters with lens, weight
  and veto, seat defaults, the configured and effective judge, the rule list with its conditions,
  decision, action details and hit limits, and the evidence locations.
- The key group is `brainEvidence`; rule condition names stay an English source table in the
  file and are worded through `brainEvidence.condition.*` with it as the fallback.
- `brainTargetsWire`, `brainTargetsPatch` and `verifyBrainTargets` take a `BrainTargetWords`
  object and keep English as the default. The policy page passes its own, so a missing model ID,
  an invalid vote weight or a pool changed elsewhere is reported in the display language and
  names the row the way the editor shows it.
- The Brain settings, including the models and council editor, are now fully translated.
- Still English by design: rule ids, decisions, condition values and reasons, lens names,
  resolved model labels and evidence paths reported by the engine.
- Checks:
  - The Brain settings jsdom test's policy case now also covers a voter, a seat default, a judge
    that is also a voter, a rule with a condition, reason and hit limit, and the evidence
    locations, in English and then in Turkish.
  - Catalog parity and the key guard pass; desktop tests pass (912); typecheck clean.

### Live fleet in the project office and the session story (2026-11-04)

- The project office now shows the subagent fleet of the project's live conversations, as the
  WebUI office does: each subagent with its status, tool log, context load and final text, its
  transcript, the leader, and the tool calls the desks animate.
- The WebUI fleet store's `subagent.event` fold moved to `@wrongstack/project-surfaces/office/fleet-fold`
  (`applyFleetEvent`), with its transcript helpers and the `SubagentEvent` and
  `FleetTimelineEvent` types in `office/fleet-transcript`. The WebUI store calls it unchanged;
  the event's time and the final-text cleaner are options, so a replayed desktop journal keeps
  each agent's own start and finish times.
- Each desktop conversation folds its `subagent.event` frames into `EngineState.fleet`.
  `ProjectOffice` keeps the readers of the project's running agent conversations open while
  the office is shown and merges their fleets (`office-fleet.ts`): agents, transcripts (the
  conversation's own `agent.timeline.message` lines when it has them), the leader, and tool
  calls from the `tool.started` and `tool.executed` activity frames, newest first. The merge
  only runs when a fleet, a transcript or the tool calls change, not with every streamed token.
- The session story's roster now lists the conversation's subagents from the same fleet.
- Not ported on purpose:
  - The story's context request has no trigger here: the conversation's context button opens
    the desktop's own context dashboard instead of the story's context tab.
  - The WebUI analytics dashboard reads an event buffer nothing in the WebUI posts to, so it
    stays out; usage and side effects are shown on the history page.
- Checks:
  - New `office-fleet.test.ts`: the engine fold (leader, spawn, tool, completion with its
    next-steps block removed, frame times, another conversation's events ignored), the
    project merge, and the story roster rendered from the fleet.
  - `desktop-office-feed.test.ts` covers the handed-over fleet in the feed hooks.
  - WebUI fleet store, transcript, multi-session, handler and panel tests pass unchanged (201).
  - Desktop tests pass (916). WebUI tests pass (6239) apart from two context-timeline
    number-format checks that fail under a non-English default locale, unrelated to this change.
  - Typecheck is clean for desktop, WebUI and project-surfaces.

### Language-aware file editor (2026-11-04)

- Editing a file now opens the code editor the WebUI uses: Monaco 0.57 through
  `@monaco-editor/react` 4.7, the same versions the WebUI pins, bundled with the desktop (never a
  CDN copy; the content policy only allows the app's own scripts and workers). It brings syntax
  highlighting by file extension, Monaco's own find and replace, multi-cursor editing and, for
  TypeScript, JavaScript, JSON, CSS and HTML, the language workers Monaco ships.
- Completions use the WebUI's `completion.request` workflow: the text around the caret, the
  whole file while it is small, and whether the engine may ask a model, with the same rules and
  cache. The pure rules moved to `@wrongstack/project-surfaces/lib/completion`; the WebUI path
  is a re-export.
- The editor loads the first time a file is edited (its chunks stay out of the start-up
  bundle), follows the light, dark and high-contrast appearance, and keeps its selection on its
  holder so Reference and Quote work as they do in the plain editor.
- A "Plain text editor" toggle next to Edit file switches back to the earlier textarea editor
  and its helpers; the choice is remembered on this desktop. When the code editor cannot load,
  the file opens in the plain editor with a notice.
- `native-files.mjs` waits for the code editor and then switches to the plain editor for its
  existing textarea checks. Not run in this pass (native checks are batched at the end).
- Checks:
  - New `code-editor.test.ts`: the completion request and its cache key, reply parsing, the
    remembered editor choice with and without storage, and quoting the code editor's
    selection.
  - WebUI completion tests pass through the re-export (21).
  - Desktop tests pass (920); typecheck clean for desktop, WebUI and project-surfaces; a
    production build places Monaco in its own lazy chunks with its workers and icon font.

### Conversation collaboration bar (2026-11-04)

- A conversation's Activity view now carries the WebUI's collaboration bar: who is watching
  the run, joining as an observer, annotator or controller, the open note count, pause and
  resume, handing control to another participant, and injecting a result for a running tool
  call (the calls still running are offered as targets).
- The panel moved to `@wrongstack/project-surfaces/collab/CollabPanel` with the `collab.*`
  types (`collab/types`); the WebUI component is a wrapper on its WebSocket and chat store, and
  its lane disposal clears the parked panel state through `forgetCollabSession`. Wording comes
  from the shared `activity:collab.*` catalog in all seven languages.
- Desktop transport (`session-collab-model.ts`): requests go out on the conversation's engine;
  replies are read from its journal reader, and only frames stamped after the bar opened reach
  it, so a replayed history never shows an earlier run's participants. A request the engine
  refuses reaches the bar as a collaboration error.
- The engine decides the roles: without a role authorizer, which neither the WebUI server nor
  the desktop engine configures, annotator and controller are refused and the bar shows the
  engine's reason. While joined, the engine mirrors the run as `collab.event` frames, which the
  conversation journal records.
- Checks:
  - New `session-collab.test.ts`: live-only frames and refusals, running tool calls as
    targets, and the shared panel joining as an observer and showing the participant in jsdom.
  - WebUI dock inspector, collab handler and slash routing tests pass (264).
  - Desktop tests pass (923); typecheck clean for desktop, WebUI and project-surfaces.

### Reconnecting a stopped conversation and reconnect diagnostics (2026-11-04)

- The native host has `session.reconnect`: it starts a stopped agent conversation's engine
  again on the same record and journal, resuming the WrongStack session the journal recorded
  (`--resume`, never a fork). The conversation keeps its id, tab and history, and its journal
  reader continues where the stopped engine left it. It refuses unknown conversations,
  terminals, engines still running or starting, a fork, and an invalid recorded identity, and
  each refusal leaves the record as it was. A reused runtime drops an earlier restore answer
  before starting, so that answer cannot read as this start being ready.
- A conversation whose engine stopped (error, interrupted, or stopped by the user) shows a
  reconnect notice under its error: the desktop reads the recorded session from the journal's
  `session.start` frame and asks the host to resume it. A conversation that never recorded a
  session is told to start a new one instead.
- The interrupted message the host stores now points at reconnecting instead of starting a new
  session.
- Reconnect diagnostics, the desktop's counterpart of the WebUI's refresh diagnostics, sit under
  the project's engine diagnostics: running and stopped counts, the desktop settings this window
  keeps, and for each agent conversation its engine state and error, how far this window has
  read its journal (not read, reading with a percentage, read to the end, or kept from an
  earlier view), the recorded session, the last journal entry, the last change, and a
  reconnect where the engine stopped. The shared `DebugDashboard` takes an `after` slot for it.
- Checks:
  - Rust `reconnect_refuses_unknown_terminal_running_and_forked_conversations`; all 32 native
    host unit tests pass; rustfmt clean. The reconnect itself was not run against a real engine
    in this pass (native checks are batched at the end).
  - New `reconnect.test.ts`: which conversations can reconnect, the recorded session, journal
    states and stored settings size, the reconnect call paging the journal, the notice in
    Turkish with a conversation that recorded nothing, and the diagnostics table.
  - Desktop tests pass (927); typecheck clean for desktop and project-surfaces.

### Conversation usage in the display language (2026-11-04)

- The conversation's Usage & cost page and its worker delegations follow the display language
  in all seven languages: the token traffic and its segments, the last provider request and
  current context cards, cache behavior with the routed provider table, the estimate with its
  coverage, rate sources and worker total, the conversation footprint, and each finished
  delegation with its outcome, turns, tool calls and duration.
- Key groups `usageView` and `delegationsView`. `usageNumber`, `usageMoney` and `usageRatio`
  take the word for a missing value and keep English as the default; amounts stay in USD.
- Still English by design: provider and model names, delegation targets and statuses, and the
  summaries workers reported.
- Checks: new `session-usage-i18n.test.ts` renders the page with a priced snapshot and a failed
  delegation in English and Turkish; catalog parity and the key guard pass; desktop tests pass
  (928); typecheck clean.

### Side effects and context dialogs in the display language (2026-11-04)

- The conversation's side effects page follows the display language in all seven languages:
  source and refresh, loaded and retained counts, the paging window, search, kind and sort
  filters, CSV copy and download notices, the empty states and the record inspector. Group
  `effectsView`; operation kinds are worded through `effectsView.kind.*` with the old English
  labels as the fallback for kinds the engine adds later.
- The context inspector (`contextPanel`) and the context editor (`contextEdit`) follow it too:
  estimates and sections, compaction results with each reduction phase, the quality flag and
  digest, the instructions reader, repair, compaction and clearing with its confirmation; and
  in the editor the summary line, message rows, text trimming and cuts, validation, the repair
  preview and the apply button. `withTextRange` and `metricsSummary` take their wording and keep
  English as the default. This closes the English action labels in `ContextEditorDialog` that
  `desktop-v2-vs-webui.md` cites.
- Still English by design: engine messages and validation errors, message roles, context mode
  names, tool names and model-validation errors from the side-effect and context models.
- Checks: new `session-effects-i18n.test.ts` (a paged runtime window with a shell and a file
  write, the record inspector) and `context-dialogs-i18n.test.ts` (the inspector, and the
  editor with a user message chosen together with its reply), each in English and Turkish;
  catalog parity and the key guard pass; desktop tests pass (930); typecheck clean.

### Context modes and cache layout in the display language (2026-11-04)

- The rest of the context inspector follows the display language in all seven languages: the
  context modes list with each mode's thresholds, use, edit and delete, the mode form and its
  validation (`contextModes`), and the last request's cache layout, lanes, segments, cache
  breakers, the next request and what the next compaction keeps (`residency`).
- The shared residency vocabulary from `@wrongstack/core/utils/residency-labels` (segments,
  lanes, hints, verdicts, retention classes) is worded through `residency.*` with the core label
  as the fallback for values added later. `modePayload` takes a `ModeWords` object and keeps
  English as the default.
- Still English by design: mode ids, names and descriptions, provider and model ids, and cache
  breaker kinds and details reported by the engine.
- Checks: `context-dialogs-i18n.test.ts` now also renders a custom active mode, a cache layout
  with a verdict and the retention rows in English and Turkish; desktop tests pass (930);
  typecheck clean.

### Session workbench, draft conflict and status bar in the display language (2026-11-04)

- The session workbench follows the display language in all seven languages: the open session
  tabs and their detach buttons, new session, stop session, the draft restore error and retry,
  and the restoring and opening terminal states (`workbench`).
- The draft conflict notice is translated, including the version comparison, the delivery,
  files and attachments line, and the replace confirmations (`draftConflict`).
- The status line under the composer is translated: run state, the context meter and its
  accessible name, cache and memory chips, the provider limit warning, the iteration counter,
  token counts, the cost estimate and refresh (`statusBar`).
- Still English by design: session titles, file and attachment names, and delivery mode ids.
- Checks: new `workbench-i18n.test.ts` renders the workbench and the status bar in English and
  Turkish; desktop tests pass (PASSED); typecheck clean.

### Composer attachments and controls in the display language (2026-11-04)

- The controls around the composer follow the display language in all seven languages: the
  attached file chips, their quote view and line range editor with its preview and validation
  (`referenceChips`), the `@` file and `$` skill suggestions (`mentionPicker`), dictation
  (`dictation`), the continuation mode and YOLO level selects with their explanations
  (`autonomyControl`), and the pictures an `image_generate` call saved (`generatedImages`).
- The generated image placeholder now keeps a reason code and words it at render time; the YOLO
  level table keeps only ids and preferences, with labels and explanations from the catalog.
  Continuation mode labels fall back to the model's English label.
- Still English by design: file paths, skill names and descriptions, and recognizer messages
  reported by the platform.
- Checks: new `composer-parts-i18n.test.ts` renders the chips with the range editor open, the
  continuation and YOLO controls, and an unreadable generated picture in English and Turkish;
  desktop tests pass (PASSED); typecheck clean.

### Plan templates, chain suggestions, agent browser and MCP tasks in the display language (2026-11-04)

- Four conversation panels follow the display language in all seven languages: plan templates
  (`planTemplates`), the suggested fallback chains on the model policy page
  (`fallbackSuggest`), the live agent browser with its picker and console and network log
  (`agentBrowser`), and the session MCP tasks page with its filters, task states, observation
  notes and the cancellation dialog (`mcpTasks`).
- The MCP task status table moved to the catalog (`mcpTasks.status.*`); the YOLO and
  continuation wording in German now uses the catalog's established word for a conversation.
- Still English by design: template names, steps and categories, model and provider ids, the
  model's rationale, page titles, URLs and console text, MCP server, tool and task ids, and the
  element note added to a message (it is model-facing context).
- Checks: new `session-panels-i18n.test.ts` renders plan templates while a turn runs, a model
  ranked chain suggestion, and an MCP task waiting for input in English and Turkish; desktop
  tests pass (PASSED); typecheck clean.

### Conversation parts in the display language (2026-11-04)

- The remaining conversation pieces follow the display language in all seven languages: the
  engine prompt queue (`composerQueue`), the paste-as-code hint (`pasteHint`), the agent mode
  select (`agentMode`), the reported context figures (`contextLive`), the memory injector runs
  (`memoryInjections`), the agent transcript tabs and their tool steps (`agentTabs`), the
  keyboard shortcuts dialog (`shortcutsView`), the model comparison table (`modelCompare`), the
  refined draft word diff (`refineCompare`), and the terminal, PDF and project tools states.
- `shortcutGroups` gives each group and fixed shortcut an id for its translated text;
  `comparisonRows` takes a `ComparisonWords` object with English as the default.
- Still English by design: queued prompt text, agent and mode names, memory text and gates,
  model names and catalog values, and the function key rows of the shortcuts dialog, which
  use the desktop command descriptions (worded with the commands).
- Checks: new `conversation-parts-i18n.test.ts` renders the queue, context figures, memory
  panel, shortcuts dialog and draft diff in English and Turkish; desktop tests pass (PASSED);
  typecheck clean.

### Desktop commands and palette actions in the display language (2026-11-04)

- The desktop commands follow the display language in all seven languages wherever they are
  shown: the `/help` dialog with its categories and aliases, the slash suggestions under the
  composer, the Ctrl+K palette's page actions, and the function key rows of the keyboard
  shortcuts dialog (`commandHelp`). The palette's own actions are translated too
  (`paletteActions`).
- `desktop-command-text.ts` words a command by its name (`commandHelp.cmd.<name>`, `!` read as
  `-force`) with the command table's English as the fallback; the table itself is unchanged.
- Still English by design: command names, usage and aliases, and the hunt commands, whose
  labels and descriptions come from the shared hunt table.
- Checks: new `command-help-i18n.test.ts` checks that every command outside the hunts has a
  catalog entry equal to its table description, and renders the help and shortcuts dialogs
  in English and Turkish; desktop tests pass (PASSED); typecheck clean.

### Confirmation, fleet, provider visibility and review policies in the display language (2026-11-04)

- Four settings panels follow the display language in all seven languages: the tool
  confirmation mode with every destructive-operation category (`execPolicy`), fleet capacity,
  companions and next-step guidance (`fleetPolicy`), the provider visibility control and its
  dialog (`providerVisibility`), and the Chimera and continuous review policy
  (`reviewPolicy`).
- Destructive-operation categories are worded by kind with the model's English as the
  fallback; the companion feature names stay as product names in every language.
- Still English by design: provider ids, model references and fallback chain entries.
- Checks: new `settings-policies-i18n.test.ts` renders the four panels with YOLO on, a disabled
  provider and a missing review profile in English and Turkish; desktop tests pass (PASSED);
  typecheck clean.

### Tool availability, global instructions, network access, plugins and configuration check in the display language (2026-11-04)

- Five more settings panels follow the display language in all seven languages: tool
  availability with its counts, filters and per-tool cards (`toolAccess`), global instructions
  with the editor, preview, reload and save states (`userInstructions`), browser and network
  access (`networkPolicy`), per-plugin controls (`pluginToggles`), and the configuration
  check with its repair confirmation (`configDoctor`).
- Still English by design: tool names, owners, descriptions and parameters, plugin summaries
  from the plugin catalog, the instruction file path, the browser policy messages the engine
  returns, and changed setting paths.
- Checks: new `settings-tools-i18n.test.ts` renders the four static panels and a loaded tool
  catalog in English and Turkish; desktop tests pass (PASSED); typecheck clean.

### Availability windows and background services in the display language (2026-11-04)

- The model availability windows follow the display language in all seven languages: each
  window's state, behavior, provider, model, times, timezone, weekdays and local time preview,
  including the weekday names and the accessible names of every field (`availability`). The
  check that blocks saving an invalid window words its message the same way:
  `availabilityIssue` takes an `AvailabilityWords` object with English as the default, and
  `availability-words.ts` builds it for the editor and the settings save check.
- Background services (`bgServices`) are translated, including the service states the engine
  reports (healthy, degraded, offline, unavailable, error) with the raw value as the fallback.
- A new window's default label is written in the display language; labels the user typed are
  kept as typed.
- Still English by design: provider and model ids, timezones, service names, versions and the
  messages the engine returns for a service action.
- Checks: new `availability-services-i18n.test.ts` renders an allow window and a service list
  and words an invalid window in English and Turkish; desktop tests pass (PASSED); typecheck
  clean.

### Refinement, limits and cost tier settings in the display language (2026-11-04)

- The prompt refinement policy with its route, saved refiner preview and sample
  (`refinePolicy`), the context, output and worker budget limits (`limitsPolicy`), and the cost
  tiers with their budgets, role and phase routes and leader switching (`tierPolicy`) follow
  the display language in all seven languages.
- The leader switching options now carry their ids as option values, so a translated label
  never becomes the saved value.
- Still English by design: the limit explanations and ranges from the shared limits contract,
  tier, route and profile names, and provider and model ids.
- Checks: new `refine-limits-i18n.test.ts` renders the three panels with a missing refiner
  profile and a tier in English and Turkish and checks the saved option value; desktop tests
  pass (PASSED); typecheck clean.

### Jev judgments and model visibility in the display language (2026-11-04)

- The Jev settings (`jevSettings`) follow the display language in all seven languages: the
  account line, route, model, endpoint, timeout and key fields, the actions, each judgment's
  name, the judgment check report and the activity list. Judgment names are worded by id with
  the English table as the fallback.
- Model visibility (`modelVisibility`) is translated: the provider, search and filter controls,
  each model card, the saved model and provider rules, and the review dialog with the
  references it removes.
- Still English by design: account status and readiness values, judgment outcomes and reasons
  from the engine, and provider, model and rule ids.
- Checks: new `jev-visibility-i18n.test.ts` renders both panels with engine replies in English
  and Turkish; desktop tests pass (PASSED); typecheck clean.

### Fallback chains, profiles and model routes in the display language (2026-11-04)

- The model policy settings (`modelPolicy`) follow the display language in all seven
  languages: the shared model reference field and catalog notice, ordered fallback chains with
  their move and remove controls, named fallback profiles, and the role and phase model routes
  with their reasoning controls. The review, refinement and tier settings that reuse these
  fields pick up the same wording.
- Profile options now carry the profile name as their value explicitly.
- Still English by design: profile and route names, provider and model references, and the
  reasoning mode and effort values the engine accepts.
- Checks: new `model-policy-i18n.test.ts` renders the fallback and routing panels with a
  referenced profile in English and Turkish; desktop tests pass (PASSED); typecheck clean.

### Provider health, quota and model access tests in the display language (2026-11-04)

- Provider health and quota (`providerHealth`) follow the display language in all seven
  languages: quota cards with their windows, resets, balance and observation note, the refresh
  results, the model waiting room with its counters and clear confirmation, and the recent
  provider events. `quotaPercent` and the date helper take the missing-value word from the
  caller with English as the default.
- Model access tests (`providerTests`) are translated, including the run summary, the result
  table headings and the reported result states (with the raw value as the fallback).
- Still English by design: provider, meter, window and model ids, error kinds and messages from
  the engine, and balance values.
- Checks: new `provider-pages-i18n.test.ts` renders a quota card, the health page and the
  model tests in English and Turkish; desktop tests pass (PASSED); typecheck clean.

### The TechStack page in the display language (2026-11-04)

- The project TechStack page (`techStack`) follows the display language in all seven
  languages: analysis depth and model, the job card, the summary counters, the snapshot note,
  the views, dependency filters and table, workspaces, findings and the report export.
- `techstack-text.ts` words the engine's TechStack values (dependency status, scope, coverage,
  job phase, depth and severity) through `techStack.value.*`, with the engine's own words as
  the fallback for values added later. Severity and research model options now carry their
  values explicitly.
- Still English by design: package, ecosystem, workspace and model names, versions, file
  paths, and errors returned by the engine. The dependency detail, trends and remediation
  panels are translated separately.
- Checks: new `techstack-i18n.test.ts` renders a saved snapshot in English and Turkish; desktop
  tests pass (PASSED); typecheck clean.

### TechStack dependency detail, trends and remediation in the display language (2026-11-04)

- The rest of the TechStack page follows the display language in all seven languages: the
  dependency detail with its version facts, registry flags, findings and evidence
  (`techDetail`), the health trends with the chart and version movement table (`techTrends`),
  and the remediation plan with selection, confirmation and results (`techRemedy`).
- Evidence kinds, finding types and finding actions join the shared `techStack.value.*` words;
  every TechStack view now words engine values through `techWord`.
- Still English by design: package names, versions, licenses, package URLs, rationales,
  breaking-risk notes, suggested commands and engine details.
- Checks: new `techstack-panels-i18n.test.ts` renders a dependency with a model finding, the
  trends and a remediation plan in English and Turkish; desktop tests pass (PASSED);
  typecheck clean.

### Project Kit in the display language (2026-11-04)

- The Project Kit page follows the display language in all seven languages: the catalog,
  effect labels, detail facts, run preparation, prepared request, tests, history and source
  files (`projectKit`), the kit creation request (`kitCreate`), the saved-parameter conflict and
  restore notices (`kitDraft`), and the parameter form, value view and schema details
  (`kitForm`).
- Form feedback is worded through the catalog too: `kitInputErrors` takes a `say` function
  (English by default) and the page passes `kitErrors.*`.
- Still English by design: kit names, descriptions, guides, parameter names, schema types,
  run actions and statuses, engine errors, and the model-facing kit and creation requests.
- Checks: new `kit-i18n.test.ts` renders the form, value view, schema details, creation
  request and page in English and Turkish and words form feedback in Turkish; desktop tests
  pass (PASSED); typecheck clean.

### Prompt library, template form and journal in the display language (2026-11-04)

- The prompt workspace dialog (`promptWorkspace`), the prompt library with its filters,
  preview, variables and insert actions (`promptLibrary`), the template authoring form
  (`promptTemplate`) and the prompt journal with its filters, entries, paging and export
  notices (`promptJournal`) follow the display language in all seven languages.
- Still English by design: template titles, categories, sources, variant names, variable
  names, prompt text, engine errors, and the exported Markdown/JSONL file contents.
- Checks: new `prompt-library-i18n.test.ts` renders the template form and a journal page in
  English and Turkish; desktop tests pass (PASSED); typecheck clean.

### Prompt refinement and instruction presets in the display language (2026-11-04)

- The prompt refinement dialog with its versions, recovery guidance, refiner options and
  send actions (`refineDialog`), the saved refinement notice in the composer (`savedRefine`)
  and the instruction presets editor with variant names, scope choices, source review and
  checks (`systemPrompts`) follow the display language in all seven languages.
- Refinement recovery reports its guidance as a code (`kind`), so the dialog words it from the
  catalog; the English `guidance` stays for other callers.
- Still English by design: prompt and refined text, preset names and instruction text,
  validation messages from the engine, provider and model ids, and engine errors.
- Checks: new `prompt-refine-i18n.test.ts` renders the refinement dialog, the saved notice and
  the presets editor in English and Turkish; desktop tests pass (PASSED); typecheck clean.

### MCP connection editing and authorization in the display language (2026-11-04)

- The MCP connection editor (`mcpEditor`), the environment and header editor with separate
  wording per kind (`mcpSecrets.env.*`, `mcpSecrets.headers.*`) and the OAuth authorization
  panel (`mcpAuth`) follow the display language in all seven languages.
- The authorization summary is worded through the catalog: `mcpAuthSummary` takes a `say`
  function (English by default) and the panel passes `mcpAuth.summary.*`.
- Still English by design: connection names, executables, arguments, URLs, environment and
  header names, scopes, client ids and engine messages.
- Checks: new `mcp-connection-i18n.test.ts` renders the editor and the authorization panel in
  English and Turkish and words an authorization summary in Turkish; desktop tests pass
  (PASSED); typecheck clean.

### MCP content, tools and composer picker in the display language (2026-11-04)

- The MCP resources and prompts browser (`mcpContent`), the tool runner (`mcpTools`) and the
  composer's MCP picker (`mcpPicker`) follow the display language in all seven languages.
- `parseToolInput` reports why input was refused (`reason: 'json' | 'object'`, with the parser
  `detail`), so the runner words it from the catalog; the English `error` stays.
- Still English by design: server, resource, prompt and tool names, URIs, descriptions,
  prompt roles, server status values, the JSON parser detail, engine messages, and the text
  copied or appended to the draft with its source attribution.
- Checks: new `mcp-content-i18n.test.ts` renders the picker, the content browser and the tool
  runner in English and Turkish; desktop tests pass (PASSED); typecheck clean.

### Desktop Kanban tools in the display language (2026-11-04)

- The desktop-only Kanban tools follow the display language in all seven languages: task
  release and board transfer (`kanbanTask`), merge (`kanbanMerge`), chain (`kanbanChain`),
  goal metrics with their statuses (`kanbanMetrics`), the board toolbar and the board creation
  dialog (`kanbanBoard`), and the contract map with its kinds, states, enforcement levels and
  relation types (`contractMap`).
- Metric status, contract kind and enforcement options now carry an explicit `value`, so the
  engine still receives the enum value while the label is translated; `endpointLabel` takes the
  kind and card wording (English by default).
- Still English by design: card, board, metric and contract titles, waiver actors and reasons,
  engine messages, the release reason sent to the engine, and the exported task graph.
- Checks: new `kanban-task-i18n.test.ts` and `kanban-board-i18n.test.ts` render the task tools,
  the board dialog and the contract map in English and Turkish; desktop tests pass (PASSED);
  typecheck clean.

### Worktrees in the display language (2026-11-04)

- The project worktrees page with live checkouts, change summaries, leftovers and their
  confirmations (`worktrees`), the list/lanes/graph layouts with worktree statuses
  (`worktreeView`) and the worktree history timeline with outcomes, phases, failure stages and
  lifecycle steps (`worktreeHistory`) follow the display language in all seven languages.
- Cleanup and merge results are worded through the catalog: `cleanupOutcome` and
  `mergeOutcome` take a `say` function (English by default).
- Still English by design: branch names, directories, owner labels, file paths, commit hashes,
  engine reasons and errors, and durations.
- Checks: new `worktree-i18n.test.ts` renders the lanes and the history and words cleanup and
  merge results in English and Turkish; desktop tests pass (PASSED); typecheck clean.

### Desktop Code Atlas additions in the display language (2026-11-04)

- The desktop's additions to the shared Code Atlas follow the display language in all seven
  languages: the index button and analysis tabs (`atlasHost`), the subsystem, dependency
  matrix and change impact views (`atlasViews`), the boundary map (`atlasBoundary`), the node
  evidence with facts, centrality, WrongTrace signals, SAGE knowledge and file history
  (`atlasDetails`), and the graph canvas controls and caption (`graphCanvas`).
- The analysis tab labels are read when the shared atlas renders, so they follow a language
  change without rebuilding the host.
- Still English by design: file, symbol, subsystem and group names, relation labels, memory
  text and kinds, journal summaries and actors, and engine errors.
- Checks: new `atlas-i18n.test.ts` renders the three analysis views and the node evidence and
  reads the tab labels in English and Turkish; desktop tests pass (PASSED); typecheck clean.

### Code Assist, model picker and the last desktop views in the display language (2026-11-04)

- Code Assist with its presets and edit notes (`codeAssist`), the before/after edit review
  (`codeReview`), the engine data panels (`engineData`), the Brain decisions panel and answers
  (`brainDecisions`), the profile model picker with its comparison bar and detail line
  (`modelPicker`) and the saved form input conflict (`persistedFields`) follow the display
  language in all seven languages.
- `brainAnswerText` and `modelDetailLine` take their wording as a parameter (English by
  default); the `/brain` command output stays English.
- With this batch every desktop-v2 component that renders its own text reads the catalog. The
  re-scan finds only invariant errors and DOM lookups, no shown text.
- Still English by design: file paths, symbols, model and provider ids, engine statuses and
  errors, Brain questions and outcomes, and the saved form input format error.
- Checks: new `assist-misc-i18n.test.ts` renders Code Assist, the edit review, an engine data
  panel and the Brain panel and words a Brain answer and a model detail line in English and
  Turkish; desktop tests pass (PASSED); typecheck clean.

### Focus shortcuts work in every display language (2026-11-04)

- Defect: Ctrl+/ (focus the composer) and a repeated Ctrl+F (back to the find field) looked
  their target up by its English accessible name (`Message WrongStack`, `Find in
  conversation`). Since those names follow the display language, both shortcuts did nothing in
  any language but English.
- Fix: the composer is found by its `.composer-input` container and the find field by a
  `data-find-input` marker that names its scope. Accessible names are unchanged.
- Checks: new `translated-focus-shortcuts.test.ts` presses both shortcuts in a Turkish window
  and checks where focus lands; desktop tests pass (PASSED); typecheck clean.

### Conversation notices in the display language (2026-11-04)

- Gap: the notices above the composer (stream warnings, model switches and reroutes,
  checkpoints, missing cost estimates, persisted approvals, background delegation results,
  MCP servers dropping or returning, iteration limits, loop stops, damaged journals, failed
  compaction, blocked providers and tier proposals) were built as English sentences in the
  engine-state reducer and shown as they were in every language.
- Change: each notice now keeps its wording as catalog lines under `notices` with their
  values, nesting lines for the words that vary (an unknown event, the provider, id lists).
  `ConversationNotices` renders that wording in the display language, including the hint and
  the tier proposal's action label. The English `text`, still what repeats are recognised
  by, is rendered from the English catalog, so it stays byte-identical; engine content (error
  details, reasons, prompt previews) is shown as it came. Delegation notices use their own
  lines instead of the WebUI protocol's English formatters. 52 keys in all seven languages.
- Checks: new `conversation-notices-i18n.test.ts` pins the English of all 34 notice branches
  to the earlier sentences, checks every key each branch uses exists in all seven languages,
  and renders notices, hints and an action in Turkish; the existing notice tests and the
  catalog guard pass; typecheck clean.

### Composer messages in the display language (2026-11-04)

- Gap: what the composer reports when a message cannot be sent, is queued, steers a run or
  carries attachments (history still syncing, no provider, pending questions, an older
  engine, queue and steer outcomes, BTW receipts, attachment type, size and count limits,
  unreadable files, draft conflicts, the topic-change prompt) was English text from the
  composer model, the attachment model and the composer itself, shown as it was in every
  language.
- Change: those messages are now lines of a `composerMessage` catalog group. The models build
  their English from the English catalog (`englishText`, in the new pure `desktop-text.ts`),
  so it stays byte-identical, and the composer, its attachment picker and its topic prompt
  render error, notice and reason text through `localizedText`, which recognises an English
  line of the group (values carried over) and shows it in the display language; other text,
  such as an engine's own message or a slash command's output, is shown as it came.
  `SessionComposer` keeps its line count (1054). 40 keys in all seven languages.
- Checks: new `composer-messages-i18n.test.ts` pins the earlier English of the model
  messages, turns every English line of the group back into its line in six languages with
  its values, checks that each line is recognised as itself only, that other text passes
  through, and that the English the composer still writes matches its catalog lines; desktop
  tests pass (274 files, 966 tests); typecheck clean.

### Settings editor messages in the display language (2026-11-04)

- Gap: the validation messages of the price-tier, role runtime, session model plan and tool
  confirmation editors (invalid thresholds and prices, budgets, availability, model policy,
  lane counts, plans or modes changed elsewhere) were English in every language. The role
  runtime editor also showed them with an `Error:` prefix.
- Change: the four models build those messages from a `settingsMessage` catalog group in
  English (`englishText`), unchanged, and the session model plan, role runtime, WrongStack
  settings and model catalog pages show their error through `localizedText`, so a known
  line appears in the display language with its values; other errors are shown as they came.
  The role runtime editor shows the error message without the `Error:` prefix. No hotspot
  grew. 21 keys in all seven languages.
- Remaining English by design: field names inside a few of these lines (a price field or
  budget label written by the model), engine protocol-integrity errors and slash command
  output.
- Checks: new `settings-messages-i18n.test.ts` pins the earlier English of the validators,
  turns every line of the group back into its line in six languages with its values, and
  checks each line is recognised as itself only; desktop tests pass (275 files, 969 tests);
  typecheck clean.

### SAGE recover and mark-permanent answer on the desktop (2026-11-04)

- Defect (found by the rewritten native Memory scenario): in the desktop's shared SAGE
  surface, Recover on a deleted memory and Mark as Permanent always ended with "The memory
  store did not respond" after 20 seconds, although the engine had recovered the record and
  replied at once (the reply is in the project journal). The shared ack helper waits for a
  reply carrying its own `ack_` request id and hands that id to the send callback; these two
  calls ignored it. The WebUI sends them untagged and the server echoes no id, so the reply
  matched there; the desktop host tags every request, so the reply came back under an id
  the ack treated as another operation's.
- Fix: both calls send under the ack's id, as the candidate accept and reject calls already
  did; the server strips `requestId` from an update patch and echoes it on every reply.
- Checks: new `sage-ack-request-id.test.ts` requires every ack-awaited SAGE request in the
  shared manager to send under the ack id and checks the desktop host keeps that id; the
  WebUI memory-manager tests pass with the recover request now carrying it; desktop tests
  pass (276 files, 971 tests); typecheck clean. Native confirmation follows with the Memory
  scenario rerun.

### Monaco language workers start in the native app (2026-11-04)

- Defect (found by the native files scope once it reached the editor): Monaco wrapped each of
  its language workers in a `blob:` script, which the desktop's content policy refuses
  (`script-src 'self'`, no `worker-src`). In the release build the editor ran without its
  language services and the page reported four uncaught `Event` errors.
- Fix: `monaco-workers.ts` sets `MonacoEnvironment.getWorker` before the editor loads and
  starts each worker from its bundled file of the app's own origin (Vite `?worker` imports of
  Monaco's exported worker entries), chosen by language label in `monaco-worker-kind.ts`.
  The content policy is unchanged.
- The native scenario now logs each renderer page error with its stack and each console error
  with its source, so an uncaught non-Error (such as an `Event`) can be traced.
- Checks: new `monaco-workers.test.ts` covers the label-to-worker choice, that the setup loads
  before the editor's loader, uses five file workers and that the policy allows no `blob:`
  scripts or workers; native release `--files` scope PASSED on the rebuilt portable with no
  renderer errors (10 steps).

### Ranked SAGE search answers on every host (2026-11-04)

- Defect (found by the rewritten native SAGE scenario): the shared SAGE library's ranked
  results ("Ranked SAGE results") never loaded on the desktop, for two reasons.
  - The native HTTP bridge adds the selected session to every engine API request, and the
    ranked memory search and vector memory search refuse any `sessionId` (they always apply
    the non-session visibility policy and reject a selector they cannot honour, on purpose).
    The desktop showed "Unsupported search parameter: sessionId".
  - The HTTP API router reads the SAGE store for `/api/memory/search-page`,
    `/api/memory/resolve` and `/api/memory/search` from `getMemoryStore`, but no host passed it,
    so those routes answered 503 "SAGE search unavailable" on the desktop and in the WebUI alike.
- Fix: the bridge adds no session selector to those two searches (a caller's own selector is
  still dropped); `getMemoryStore` is part of the HTTP server options, settled for both hosts in
  `resolveCreateHttpServerOptions`, and both the standalone WebUI and the CLI-embedded host
  pass the same store the WebSocket memory routes use.
- Checks: new bridge test `adds_no_session_selector_to_searches_that_refuse_one` (7/7 bridge
  tests pass); the options parity test now requires `getMemoryStore` from both hosts; the
  memory search, router, static-serve and start wiring tests pass (74); webui-server and cli
  typecheck clean; on the rebuilt native release portable the SAGE scenario's ranked retrieval
  and the Memory recover step PASSED.

### Native scenarios on the shared surfaces, accessibility pass and matrix (2026-11-04)

- Why: the release matrix (33 scopes on a fresh portable) failed in every scope at its shared
  settings step, because a profile without a provider now opens on Quick setup, and the
  Memory, Kanban and Code Atlas scenarios still drove the desktop pages the shared WebUI
  surfaces replaced (SAGE in d560fd3bf, Kanban and Atlas after it).
- Scenario changes:
  - `native-smoke.mjs`: the two settings steps go through "Providers & models"; the files
    scope accepts a proposal from the shared review queue; renderer page errors and console
    errors are logged with their source; new `--a11y` scope.
  - `native-sage.mjs`, `native-sage-validity.mjs`, the Memory part of `native-projects.mjs`:
    the shared SAGE library, editor, review queue, health, audience and vector lenses. Current
    source evidence is checked through `memory.sage.get` with `reviewValidity`, because the
    desktop host offers no validity review hook to the shared surface.
  - `native-kanban-run.mjs`, `native-kanban-execution.mjs`, the Kanban part of
    `native-projects.mjs`, `native-new-surfaces.mjs`: the shared board, inspector, model
    picker, boundary sections and Kanban Agent bar. Cards are selected from the keyboard,
    because in an 800x640 window the board toolbar covers them.
  - `native-atlas.mjs`, the Atlas part of `native-projects.mjs`: the shared code tree, canvas,
    tabs, toolbar and inspector. The canvas draws only what is in view and cannot zoom out
    far enough for a large scope, so the selection is proven by the inspector; that Smart
    scope keeps a selected node is the map model's rule (WebUI `codemap-model` test).
  - `native-file-tree-scale.mjs`: waits for the full `aria-setsize`, which can arrive after
    the first row.
  - Steps the shared surfaces no longer offer were dropped (desktop-only SAGE retention field
    and injection history, Kanban board description, list view and typed-title deletion,
    Atlas sort and source pane); each is named in the scenario rewrite.
- New `native-accessibility.mjs`: axe (WCAG 2.2 A/AA) audits Mission control, Files,
  Changes, Memory, Kanban, Code Atlas and provider settings in light and dark appearance and
  fails on critical violations. Baseline on the release build: 0 critical, 25 serious
  findings (target size on small icon buttons on every screen, visible text missing from the
  accessible name on Changes and Code Atlas, one contrast finding on Code Atlas and on four
  dark screens, the Kanban board's scrollable region without keyboard access). Report:
  `.temp_files/desktop-v2-native/accessibility/native-accessibility.json`.
- Product defects the rewritten scenarios found and fixed: SAGE recover and mark-permanent
  (b32ae9cd3), Monaco workers under the content policy (d72d698a2), ranked SAGE search
  (9e26fc8ef).
- Results (release portable, `--release --bundled`):
  - Full matrix earlier today: 27/33 scopes passed. Since then on rebuilt portables: files,
    sage, atlas, goals, surfaces and a11y PASSED; history and mcp, which timed out under
    matrix load, PASSED alone (186 s, 34 s).
  - companion and default run through the Memory, Kanban, Atlas, settings, SAGE, model
    catalog, files, evidence and skills steps (23 PASS lines), then stop at the new-session
    dialog: an uncommitted change in the working tree, not part of this work, removed its
    "Session name" field, and the portable is built from the working tree. The composer
    scope stops at the same step. These three scopes, and the Kanban task-execution step
    after it, need a rerun once that change lands with its scenario update.

### Accessibility pass: serious WCAG 2.2 AA findings fixed (2026-11-05)

- Why: the native `--a11y` scope (axe, WCAG 2.2 A/AA, light and dark) reported 0 critical and
  25 serious findings on the release build.
- Fixes:
  - Target size (2.5.8): the project row's new-session button and the Code Atlas tree's
    expand and open-map buttons are at least 24 by 24 px. Surfaces use a 13px root, so the
    sizes are explicit pixels, not `h-6`.
  - Visible text in the accessible name (2.5.3): file-manager folder rows are named by
    their action, path and every column they show (`fileRowName`), and change rows by their
    own text, so speech input can say what is on screen. Code Atlas cards are named by their
    own text; their open-map button says "Open file map: <name>".
  - Contrast (1.4.3): new `success-foreground` theme token for text on a success fill
    (5.4:1 light, 7.6:1 dark), the active Kanban view tab uses the accent foreground, and
    the selected settings section and the review tray's header button use the accent ink.
  - Keyboard access to scrolling content (2.1.1): the Kanban board's scroll area is a
    focusable region named after the board.
- Gate: `native-accessibility.mjs` now fails on serious as well as critical violations.
  Target size is checked outside the Code Atlas canvas, whose cards scale with the canvas
  zoom; every card action is also offered at full size in the code tree and the inspector
  (the "equivalent" exception of 2.5.8).
- Scenario lookups that used the old names (folder rows, change rows, Atlas cards) match the
  new names by their leading text.
- Results (release portable, `--release --bundled`): a11y PASSED with 0 violations of any
  impact on all 14 audited screens (39 s); files PASSED (89 s). Desktop 975 unit tests,
  WebUI codemap, Kanban and memory component tests (184), and the desktop, WebUI and
  project-surfaces typechecks pass. `FileWorkspace.tsx` hotspot ratchet lowered to 2032.

### Performance on the release build (2026-11-05)

- `--perf` on the release portable `4f983934f096-f356dfb1eb14` (`--release --bundled`), one
  machine, other sessions' work running; report
  `.temp_files/desktop-v2-native/performance/native-performance.json`. PASSED (70 s).
- Startup: first window to engine connected 1.6 s; profile runtime ready 7.8 s; reopening the
  window against the running host 1.1 s.
- Turns: a new conversation reaches the provider in 0.24 s and finishes in 0.47 s; a later
  turn 0.14 s and 0.36 s; the first turn in a project with 20,000 untracked files 0.20 s.
- A 3,000-line (188k character) answer is on screen 0.67 s after send; one frame of 200 ms
  while it streams, scrolling never drops a frame (longest 17 ms).
- File tree with 20,000 files: refresh 10.9 s, expanding a 1,000-file folder 65 ms, 38 rows
  mounted, scrolling without a dropped frame.
- Three terminals each printing 30,000 lines: 5.8 s, 15.5k lines/s combined; the visible
  terminal's longest frame 33 ms.
- Model picker opens in 58 ms; OpenRouter's 377 models list in 0.65 s and filter in 15 ms.
- Memory: 2.1 GB working set and 3.1 GB private at idle with two projects (UI 30 MB, WebView2
  385 MB, host and 12 engine processes 1.7 GB); 3.5 GB working set after the workloads.
- Package: native executable 17.8 MB, bundled engine 140.7 MB, frontend assets 22.4 MB. The
  frontend grew from 2.7 MB with the Monaco editor (about 4 MB) and its language workers
  (TypeScript 6.6 MB, CSS 1.0 MB, HTML 0.7 MB, d72d698a2); each worker loads only when a file
  of its language is opened.

### Long German labels and the English left on the main screens (2026-11-05)

- Why: the release status lists long localized labels as a manual pass. The accessibility
  scope now checks them: after the light and dark axe audits it sets the profile's display
  language to German, reloads the window into it, walks the same screens by the catalog's own
  labels and measures every label-like text (`native-long-labels.mjs`). Text cut off without
  an ellipsis, text spilling out of its box, or an ellipsis whose full text is offered nowhere
  else fails the scope.
- Found and fixed:
  - In the desktop the shared page header's title took the desktop's own page `h1` (39 px;
    unlayered, so it beats the components layer whatever the specificity) and the Kanban
    board title's truncation cut off descenders. `surfaces.css` restores the WebUI's header
    title for the shared surfaces.
  - The screenshots showed English on the most used surfaces. Moved into the catalog (66 keys,
    7 languages): the conversation view (provider banner, welcome, loading, "Jump to latest",
    pending requests, form wait bar, side page loading lines, the message actions' disabled
    reasons), plan and task lists with their statuses, auto-continue, the draft counter and
    its title, the branch chip, the unread-mail badge, binary MCP content, the Markdown image
    placeholder, file type "Plain text" (`fileKind`), and lines in the roster, requirements,
    hunk review, file manager and settings. The project tools button showed "More tools" from
    CSS `content`; it now shows its accessible name, "Project tools".
- Still English, recorded:
  - Mission control (`FleetPanel.tsx`), the session cards and the new-session, preview and
    palette dialogs: these files hold another session's uncommitted work and were left alone.
  - The surfaces shared with the WebUI (Kanban, SAGE, Code Atlas, Office, story, context,
    diagnostics) still render about 300 English literals of their own ("5 columns / 0 tasks",
    the board view tabs, task activity lines); the same text shows in the WebUI.
- Results (release portable `9f847dbc0117-f356dfb1eb14`, `--release --bundled`): a11y PASSED
  with 0 axe violations and 0 German label findings (189 s); files PASSED on the portable with
  the catalog changes (85 s). Desktop 976 unit tests pass, including the new
  `shell-gaps-i18n.test.ts`; desktop typecheck and Biome clean. `FileWorkspace.tsx` hotspot
  ratchet lowered to 2030.

### Shared surfaces in the display language (2026-11-05)

- Why: the German walk showed the surfaces the desktop shares with the WebUI rendering English
  of their own: lines a component builds itself ("5 columns / 0 tasks", the board view tabs,
  the Kanban Agent status line, card badges, Code Atlas header and tree, SAGE paging and
  dialogs, story tables, context thresholds, council tiles, Agent Office details, pagination).
- Change: those lines come from the WebUI `activity` catalog in all seven languages: 264 keys
  under `kanbanText` and 164 under `codeMapText`, `sageText`, `storyText`, `contextText`,
  `councilText`, `officeText` and `uiText`. Enum labels on the board go through
  `kanban-labels.ts`; .ts helpers that build text (task activity, intelligence, contract
  graph) take an optional translator and stay English without one; Kanban Cleaner issues
  carry an optional message key. The Kanban Agent's server-built status line is re-rendered
  from its numbers. English is unchanged except "1 line" for a one-line file event.
- Left as data, on purpose: board column titles, task status and priority values, lifecycle
  stage and graph node kinds, `key:value` payload chips, ids, notes written to the board,
  issue text from `@wrongstack/kanban`, and the WebUI-only callers of the pager.
- The German label gate found one more: the Kanban Agent line is longer in German and its
  truncation offered the full text nowhere; it is now the line's title.
- Results: WebUI 6,239 of 6,241 tests pass; the 2 failures are locale-dependent number
  formats in context timeline tests ("25.000" for "25,000" on this machine), in files this
  change does not touch. `kanban-cleaner-parity` keeps its 2 earlier failures (it reads
  source text from a file that is now a re-export). Typecheck clean in project-surfaces,
  webui and desktop-v2; Biome clean.
- Native (release portable `8c47a2b63100-f356dfb1eb14`, `--release --bundled`): a11y PASSED
  with 0 axe violations and 0 German label findings (186 s); files (72 s), atlas (22 s) and
  sage (28 s) PASSED, and surfaces PASSED on the build before the last fix (23 s).

### Pinned sessions, Mission control language and the blocked native scopes (2026-11-05)

- Taken over: an uncommitted change from another session (since 2026-11-03) that pinned
  session cards, reworded their status and removed the new-session "Session name" field. The
  pinning, status wording and card changes landed in 66c7ffc6e (pin control with muted text and
  a 24 px target instead of reduced opacity); its rustfmt-only engine.rs change in 46ce8437c.
  The field removal was not kept: the host has no way to rename a live session afterwards
  (`session.rename` renames saved history), and its hint named defaults the host does not
  use ("Agent session" and "Terminal" are the real ones). The change is backed up in
  `.temp_files/wip-backup-1105/`.
- Mission control, the session cards and the new-session, preview and palette dialogs now come
  from the catalog in all seven languages (70 keys, `fleetView`, `workspaceDialog`); the palette
  shows a session's status in the card's words. Test: `fleet-view-i18n.test.ts`.
- With the field back, the default, companion and composer scopes ran again and found:
  - Stale scenario: the unknown slash command refusal changed in b856a431e
    ("… is not a desktop command. Your draft was not sent …").
  - A tool output's copy and save buttons and exit code sat inside its `h4`, so the heading was
    named "Output exit 0 Copy Save"; they now sit beside it.
  - With the task inspector open, the Kanban Agent panel's fixed columns pushed Save and Audit
    now past the clipped edge of the narrow board; the columns now follow the panel width.
- Results (release portable `60b382577371-f356dfb1eb14`, `--release --bundled`): default
  PASSED (49 steps, 533 s), companion PASSED (49 steps, 593 s), composer PASSED (19 steps,
  239 s), and a11y PASSED with 0 axe violations and 0 German label findings, Mission control
  included (201 s). Desktop 977 unit tests pass; WebUI Kanban component tests 80 pass.
  The first run of these scopes, overnight, stopped in companion at SAGE "Memory updated." and
  then hung for seven hours taking a screenshot; that step passed in the sage scope and in both
  later companion runs.

### SAGE page width and the last English pieces (2026-11-05)

- The desktop mounted the shared SAGE workbench without `fill`, so the project page padding
  framed it with empty margins while Kanban, Code Atlas, Office and diagnostics take the whole
  page. `ProjectSage` passes `fill`; SageTabs already fills its panel and scrolls its lists.
- German screens still showed SAGE relative dates and stat hints, Code Atlas package card
  counts and "ALL LINKS"; 11 more activity keys in all seven languages.
- Results (release portable `cb5b2a2659aa-f356dfb1eb14`): sage PASSED, a11y PASSED (0 axe
  violations, 0 German label findings), atlas PASSED twice (43 s, 27 s); WebUI 6,239 of 6,241
  tests pass (the 2 locale-dependent context timeline tests as before). Three earlier atlas
  runs stopped at "Show N more files" not becoming stable while other tools held the CPU at
  57 %; a build without this change passed once and this change then passed twice, so the
  stop is load, not this change.

### Remaining WebUI gaps closed (2026-11-05)

A current comparison against the WebUI, the TUI and the CLI (counted by the 311 client
operations, every WebUI view, settings tab and slash command, and the TUI's commands) left a
short list of features the desktop did not have. Closed here:

- **SAGE reviews.** The memory detail never showed the conversation's validity check or the
  companion model's review: both desktop hosts returned nothing. `memory-reviews.ts` folds
  them from `memory.event` frames (injector runs carry a validity check per memory,
  `memory.companion_review` the companion's verdict); the project reader keeps them for every
  conversation, the project SAGE page adds what arrives while it is open, and the profile page
  reads the newest from the projects this window has read.
- **Fonts and text size.** Appearance gains the interface font (Geist, System, or any installed
  font by name), the code font (Cascadia Code, Cascadia Mono, Consolas or an installed font),
  the text size (90 to 125 %, the window's zoom, so editors and terminals scale with it) and code
  ligatures. Stylesheets read `var(--user-font-ui|code, <their own family>)`, so nothing
  changes until a person chooses; the terminal and the Monaco editors follow the code font. The
  window zoom needs `core:webview:allow-set-webview-zoom`.
- **SDD from a saved graph.** A specification with a saved task graph runs that graph
  (`sdd.run.from_graph`), as the WebUI does, instead of planning again.
- **Analytics.** The WebUI's dashboard moved to `@wrongstack/project-surfaces/analytics` and
  renders on a new project page (Project tools → Analytics, `/analytics`). Its event and category
  breakdowns read `/api/analytics`, which no client feeds in either application; sessions,
  agents, tool calls, tokens and cost carry the data.
- **Editable side-by-side diff.** Changes offers Monaco's side-by-side diff with the working
  tree editable; applying binds to the version the diff showed (`saveFileVersion`), so a file
  that changed meanwhile is reported, not overwritten.
- **F5 transcript check.** The reconnect diagnostics (the desktop's counterpart of the WebUI's
  refresh view) also show how many messages each conversation rebuilt in this window.

Verification: desktop 283 test files / 990 tests, desktop typecheck (699 files), project-surfaces
(246) and WebUI (1,021) typechecks, the WebUI analytics dashboard test, biome on every changed
file. Native acceptance of fonts, zoom and the diff editor is pending the end-of-work native
run.

### Status bar chips, and gaps that were not gaps (2026-11-05)

- **Status bar chips.** Appearance → Status bar chooses what a conversation's status bar shows
  (prompt cache, memories in context, iteration, Git branch, tokens in and out, estimated cost),
  as the TUI's `/statusline` picker and the WebUI's dock customizer do. The state and the context
  meter always show. Hidden chips are a data attribute on the document that `status-chips.css`
  reads, so the bar's markup only gained `data-chip` names.
- Checked and left as they are, because neither WebUI component calls them: `goal.selectPhase`
  (a hook export) and `codebase.index.server.shutdown` (a client method). MCP tasks: the desktop
  polls every two seconds where the WebUI subscribes; both show the same live list.
- Verification: appearance and session-status tests (6 files, 15 tests), desktop typecheck
  (701 files), biome on the changed files.

### Command bridge: the TUI's commands on the engine (2026-11-05)

The desktop engine runs `@wrongstack/webui-server` without the CLI, so none of the TUI's own
slash commands could run there (nor in the WebUI). The bridge closes that, first wave:

- Protocol: `command.list` → `command.catalog` (name, aliases, description, arguments, whether
  it changes or deletes data) and `command.run` → `command.result` (the command's message with
  terminal colours removed, or `error`), advertised as the `command.bridge` capability.
- `@wrongstack/runtime/commands` holds commands that need no terminal, each declaring the host
  fields it reads. `/sandbox`, `/prune`, `/scout-stats` and `/init` moved there from the CLI,
  whose files now re-export them, so the TUI runs the same code.
- Both engine hosts serve them: the standalone one the desktop runs and the CLI's WebUI host.
- The desktop composer completes and runs them after its own commands (a desktop command of
  the same name wins). A command that changes or deletes data says what it will do first and
  runs when the same draft is sent again; `--dry-run` runs at once. Output keeps its lines.

Verification: desktop 285 files / 997 tests, webui-server bridge tests, the moved commands'
CLI tests, webui-protocol (261), CLI source and test typechecks, architecture gate. Next wave:
Git (`/push`, `/gitcheck`, `/gitid`), `/security`, `/tuneup`, plugin commands, then the fleet
commands.

### Command bridge: Git and security (2026-11-05)

- `/git`, `/commit`, `/gitcheck`, `/push` and `/gitid` moved to `@wrongstack/runtime/commands`
  with `runGit`; `/security` too, which brings `@wrongstack/security-scanner` into runtime
  (one `bun.lock` line). `/gitid` writes the active profile through a host function: the CLI
  keeps its config-history backup, the engines use their own profile writer
  (`updateGlobalConfig`). `/push`, `/commit` and `/prune` ask before they run on the desktop.
- Engines now serve 10 commands. Still TUI-only: `/tuneup` (it needs the CLI's config doctor,
  config history and update check, about 2,000 lines), the builtin plugins' commands (the engine
  does not set those plugins up; each command needs its own wiring) and the fleet commands.
- Verification: CLI slash suites (103 files, 1,609 tests), resource-menu tests, the bridge test,
  CLI source and test typechecks, runtime and webui-server typechecks, architecture gate.

### Command bridge: builtin plugin commands (2026-11-05)

- The engine now also serves the builtin plugins' commands: the skill library (`/skill`,
  `/skill-gen`, `/skill-search`, `/skill-install`, `/skill-import`, `/skill-update`,
  `/skill-uninstall`), the prompt library (`/prompts`, `/prompt-gen`, `/perf` and the hunts the
  desktop does not already own) and `/sync`. Each plugin is set up against an API that only
  collects its commands, so its tools, hooks and event handlers never start in the engine.
- Kept in the TUI: cloud config sync (its setup starts a background sync timer) and specialist
  triggers (the agent loop's events drive them).
- Verification: webui-server and runtime suites (407 of 408 files; the Windows handle-timing
  test in file-batch-mutations passes alone), runtime plugin-command tests, architecture gate.

### Command bridge in the WebUI (2026-11-05)

- The WebUI chat asks the engine for its command catalog when it mounts. A slash command the
  WebUI does not route itself runs on the engine when the catalog lists it, before the draft
  would go to the model; its output is written into the chat as a text block. Commands that
  change or delete data ask through the WebUI's confirm dialog; the slash picker and `/help` list
  the engine's commands after the WebUI's own.
- Verification: WebUI suite 512 of 515 files (the two locale-dependent context timeline tests as
  before), the bridge tests, WebUI typecheck (1,022 files), architecture gate.

### Command bridge: fleet commands (2026-11-05)

- `/spawn`, `/delegate`, `/director` and `/supervisor` moved to `@wrongstack/runtime/commands`
  (with the `/spawn` flag parser and its tests); the CLI files re-export them. `/delegate` brings
  `@wrongstack/agent-catalog` into runtime (one `bun.lock` line).
- `fleetSpawnCallbacks` starts workers over a fleet host and is shared by the TUI and the
  standalone engine, which drives it with its `delegate` fleet host. A worker belongs to the
  conversation that asked, so a command from a second tab no longer lands in the first tab's
  roster. The CLI's WebUI host runs its own registered fleet commands instead
  (`hostCommands`), over the CLI's fleet host.
- Kept in the TUI: `/coordinator` (claiming a task types its description into the terminal's
  next prompt), `/shadow` (the TUI's shadow reviewer controller) and `/acp` / `/ensemble` (they
  stream external agent CLIs into the terminal); `/agents` and `/fleet` already have their own
  views on both surfaces.
- The protocol contract test now counts the four command bridge message types (it was left at
  the old counts when the bridge landed).
- Verification: runtime, webui-server and affected CLI suites (478 files; the Windows
  handle-timing test in file-batch-mutations passes alone), fleet command tests, CLI, runtime
  and webui-server typechecks, architecture gate.

### Command bridge: ACP agents (2026-11-05)

- `/acp` and `/ensemble` moved to `@wrongstack/runtime/commands` with the ACP registry cache and
  the agent list renderer; the CLI files re-export them. Runtime now depends on `@wrongstack/acp`
  (one `bun.lock` line). The host hands an agent WrongStack's tools (`acpSessionSetup`, the
  fleet's `wrongstackBridgeSetup`) in the TUI and in the engines alike.
- An engine has no terminal to stream an agent's progress into, so `/acp <agent> <task>` runs as
  a fleet subagent there (as `--bg` does), and the agents view shows it; without a fleet it runs
  inline and returns the result. The CLI's WebUI host serves its own `/acp` and `/ensemble`.
- Still TUI-only: `/coordinator` (claiming a task types into the terminal's next prompt),
  `/shadow` (the TUI's shadow reviewer controller) and `/tuneup`.
- Verification: runtime, webui-server and 110 affected CLI test files (521 files, 5,410 tests;
  the Windows handle-timing tests in file-batch-mutations and acp-leader-context fail
  intermittently and pass on rerun), CLI, runtime and webui-server typechecks, architecture gate.

### Command bridge: /tuneup and follow-up turns (2026-11-05)

- `/tuneup` (`/checkup`) moved to `@wrongstack/runtime/commands` with its pure analysis; the CLI's
  analysis files are gone and the CLI command passes its own version check, config doctor and
  config history (`cliTuneupHooks`), which the CLI's WebUI host also hands the engine route.
  The standalone engine reports without them (the desktop updates itself and has no `/doctor`),
  writes fixes to its profile config with the same `.last` and `.bak` backups, and refuses
  `--pick`, which needs a terminal to ask about each fix.
- A command's follow-up turn (`runText`: `/tuneup deep`, the instruction-file hand-off of
  `/tuneup fix`) now reaches the agent: the desktop sends it through the composer, the WebUI
  as the user's message.
- Still TUI-only: `/coordinator` and `/shadow`.
- Verification: runtime, webui-server and 113 affected CLI test files (525 files), desktop suite
  (285 files; the three i18n catalog tests time out under the full run and pass alone), WebUI
  component tests (the locale-dependent context timeline test as before), typechecks for CLI,
  runtime, webui-server, desktop and WebUI, architecture gate.

### Native acceptance of the gap-closing round (2026-11-05)

- New native scope `--gaps` (`tests/native-gap-close.mjs`) drives the round through the real
  controls on the release build with its bundled engine: `/sandbox`, `/delegate list` and
  `/tuneup` run on the engine from the composer, `/prune` asks first, nothing reaches the model;
  `/analytics` opens the shared dashboard; the side-by-side diff editor applies an edit to the
  file; the interface font, the window text size (125 % zoom and back) and the status bar chips
  apply and persist.
- It found two desktop bugs, both fixed: leaving the side-by-side diff editor made Monaco throw
  "TextModel got disposed before DiffEditorWidget model got reset" (the wrapper disposed its
  models before the editor; the component now owns them), and the reload after applying an
  edit rejected unhandled when the workspace detached (it now reports the error).
- Result: `--gaps --release --bundled` PASS, no renderer errors.

### Sidebar session actions, provider quota on the rail, links that open (2026-11-05)

- A session row in the project tree stops a running agent or terminal (`session.kill`) and
  removes a session after asking (`session.remove`: a running session is stopped first, then its
  registry row, drafts and desktop transcript files go; an agent conversation stays in the
  project's history). The tree lists the running sessions and those open in tabs, then the five most
  recently used stopped ones.
- Provider quota has its own button on the main rail and a palette action: it opens the plan
  quota page directly, also when settings are already open on another section, and the rail
  marks it while that page shows.
- Bug fixed: on Windows the desktop opened links with `explorer.exe <url>`, which silently drops
  any URL with a query string, so the subscription sign-in page (and most external links) never
  reached the browser. Links now go through `ShellExecuteW`. A probe against a local echo
  server showed the old path losing both a plain query and a full OAuth authorize URL and the
  shell path delivering both intact; through it the browser reached the engine's ChatGPT
  loopback (`localhost:1455/auth/callback`).
- Native coverage: `--models` now opens the sign-in link through `open_external` against an echo
  server (the whole query must arrive) and the redirect with `error=` (the attempt must end with
  "Sign-in cancelled or timed out."); `--gaps` drives the rail quota button and the sidebar
  stop and remove on a terminal session.
- Verification: desktop suite (288 files, 1009 tests), desktop typecheck, Biome on the changed
  files, `cargo fmt --check`, `cargo test` (33 tests, including the registry removal).

### Toast-style notices close by themselves (2026-11-30)

- Defect: "Background delegation result ready", "Auto-wake: a background delegation result arrived",
  the chain-cap pause and a provider reroute appeared as notices above the composer but, unlike
  other toast-style notices, were not marked transient. They stayed on screen until the user
  dismissed each one by hand, even though the WebUI shows these as passing toasts.
- Fix: the three delegation run-event notices and `provider.model_rerouted` are now passing
  notices. They close by themselves after eight seconds, are not replayed from an older journal,
  and still land in the notification history. Their wording is unchanged. Actionable or
  unrecoverable notices (iteration limits, loop stops, damaged journals, blocked providers, tier
  proposals and update banners) remain lasting, as does the WebUI's persistent update banner.
- Checks: extended `run-event-notices.test.ts` to render all four and assert they are gone after
  the passing-notice window; new `conversation-notices-browser.mjs` mounts the real
  `ConversationNotices` in Chromium, sees all five on arrival and, after a real eight-second wait,
  only the lasting stream warning. The full desktop suite (397 files, 1582 tests), desktop
  typecheck and Biome on the changed files pass.
