<div align="center">

# WrongStack

### Ships with a Brain, a Memory, and a full toolbox. Yours to run anywhere.

**A free, open-source AI coding agent that gets better at _your_ codebase over time. It reads code, runs tools, and coordinates specialist agents — with durable memory, visible permission boundaries, and no subscription required.**

[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![tests](https://img.shields.io/badge/tests-passing-2f9e44?style=flat-square)](#status)
[![license](https://img.shields.io/badge/license-MIT-blue?style=flat-square)](LICENSE)
[![open source](https://img.shields.io/badge/open%20source-yes-ff3154?style=flat-square)](https://github.com/WrongStack/WrongStack)

---

macOS / Linux — one self-contained binary, no Node.js needed
```bash
curl -fsSL https://wrongstack.com/install.sh | sh
```

Windows
```powershell
irm https://wrongstack.com/install.ps1 | iex
```

</div>

---

WrongStack is **free, open source, and MIT licensed**. Give its leader a task:
It can work directly or delegate independent parts to specialist agents.
The **Brain** evaluates policy decisions; **SAGE** retains project knowledge
across sessions; **Kanban** tracks work and verification; the **mailbox** links
agents across clients; and **Chimera** reviews their diffs. Autonomous goal loops
and parallel workers use these same systems, rather than a separate agent engine.
Built-in tools, bundled skill playbooks, managed first-party plugins and a live
[models.dev](https://models.dev) provider catalog sit on a compact, swappable kernel.

The coding loop compares completed tool results when detecting repetition.
With the LSP plugin and hooks enabled, successful single and bulk file edits include bounded,
version-bound diagnostics or an explicit unverified notice. Research briefs
preserve API/version evidence and unresolved questions. See [agent feedback](docs/agent-feedback.md).

**Built from scratch, stands on its own.** WrongStack is not a plugin layer or an
orchestration kit bolted onto another coding tool — it's a complete agent written
top to bottom: its own compact kernel, its own provider transports with real SSE,
its own tool executor, permission policy, memory system, and multi-agent runtime.
Nothing here wraps a third-party CLI; everything works standalone.

### The scale of it

Not a thin wrapper — a real engine. The codebase is first-party,
TypeScript-strict source across a full monorepo, guarded by an extensive test
suite. Memory, tools, providers, permissions, and the multi-agent runtime are all
first-party and work together, on your machine, with no upstream agent to phone
home to.

### What's new in 1.8.27

- **Safer sign-in:** the address you paste is hidden, and its one-time code is
  exchanged only once.
- **Secrets stay masked:** also on a busy computer, and in the error message of
  a failed run.
- **Agents on Windows:** agents found outside `PATH`, such as Antigravity, start
  again.
- **Code map and SAGE:** keyboard and screen reader support, and a memory search
  that also finds ids, tags and files.

### Previously in 1.8.26

- **Stricter Goals and SDD:** a phase with open tasks is not complete, and the
  work of a failed task never reaches your project.
- **Spec runs in VibeUI:** follow SDD runs and answer the tasks in review.
- **Tech stack health:** see what is affected, what was never checked and what
  your policy blocks.
- **Safer by default:** more secrets are masked, and external agents meet your
  MCP rules for every MCP tool.

### Previously in 1.8.25

- **Finished means checked:** SDD reviewers read the files a task changed, and
  the final check of a Goal runs your project's tests.
- **Take over a Goal:** `/goal review`, `/goal merge` and `/goal pr`; the WebUI
  and Desktop review and merge too.
- **Your files:** tasks no longer fall back to your folder when Git cannot make
  a worktree.
- **Messages:** WebUI and VibeUI notice dead connections and send your last
  message again, once.

### Previously in 1.8.24

- **GitHub automation:** only people with access to the repository start runs.
- **Long runs:** Codex may think for four minutes, and open questions wait for
  your answer, also after a page reload.
- **Busy disks and Windows:** file tools have more time, and npm, pnpm and Bun
  tools accept special characters in arguments.
- **Goals and Kanban:** a phase with failed tasks never counts as complete, and
  a working agent keeps its card.

### Previously in 1.8.23

- New profiles start with YOLO and automatic continuation off.
- The CLI, TUI and WebUI warn you if they cannot save a session.
- In the TUI, end a line with `\` and press Enter to keep typing without sending.

### Previously in 1.8.22

- **Projects start again:** worktrees, a removed `project.json` and
  `wstack project rekey` no longer stop the start with an identity mismatch.
- **A clean switch between projects:** `/project switch` and the picker open the
  other project with its own settings, permissions, hooks and memory.
- **Settings that work:** saved settings that had no effect now apply, and bare
  `/todos`, `/plan` and `/fleet` open their panel.

### Previously in 1.8.21

- **Sessions you can return to:** `/resume <session-id>` works in the TUI, and
  the session you leave with `/new` can be resumed again.
- **YOLO off means off:** turning it off in the terminal or config also holds in
  WebUI and Desktop tabs, and ends a saved YOLO+.
- **A calmer terminal:** a light theme, colors that stay put, and a full disk no
  longer ends the running turn.

### Previously in 1.8.20

- **Agora works both ways:** direct mail wakes an idle run, edit and shell tools
  work without a claimed card, and a lost connection comes back by itself.
- **Lighter launch:** opening WrongStack no longer starts or downloads every
  installed ACP agent.
- **Steadier terminal:** queued messages, Esc, Ctrl+C and panels behave as
  expected, and destructive SDD board keys ask first.

### Previously in 1.8.19

- **Project data in the project:** databases move to `.wrongstack/state/` on
  the first start. Close older clients before upgrading; see
  [Project storage](docs/project-state.md).
- **Sync between machines (opt-in):** keep SAGE memories and project boards in
  step through a private repository, with encrypted, signed packets.
- **Answer from Agora:** approve tool calls and answer TUI questions from Agora.
  The first answer wins and the terminal stays usable.

### Previously in 1.8.18

- **Live MCP activity:** follow progress and logs in the REPL, TUI or WebUI.
  Refresh a connected server's tools without restarting it.
- **Lazy servers:** distinguish cached tools from registered tools and tools
  visible to the model. A failed refresh preserves the last complete list.
- **TUI images:** paste a local image path into your prompt. Quote paths
  containing spaces.

### Previously in 1.8.17

- **Offline session evidence:** run `wstack chronicle evidence <session-id>`
  from the project root to see which records refer to one session. The JSON
  report omits conversation text and never treats missing data as zero.
- **Reusable specialists:** `create_specialist` lets a leader request a new
  project role that remains available in later sessions.
- **Workflow compatibility:** remove references to the retired dead-code
  scan and fix tools from saved workflows before upgrading.

### Previously in 1.8.16

- **Agora host mode:** `wstack --from-agora` reports its own state to Agora and
  wakes on unread-mail notices without reading the inbox by itself.
- **Tool audit recording:** set `session.toolAudit: true` to append every tool
  call to the session's tamper-evident audit log. `wstack audit` lists the calls
  the log is missing.
- **Pinned MCP presets:** bundled presets run fixed versions, and the
  recommended list now offers GitHub's, GitLab's and Brave's own servers.
- **sqlite-inspector:** read the schema of a project SQLite file and query it
  read-only.
- **Skill previews:** add `--check` or `--dry-run` to see what an install,
  import, update or removal would change.

### Also new since 1.8.4

- **Chimera follow-up** is always your decision. The **Follow up** button
  sends one prompt to the reviewed session, only when it is open and idle.
- **Desktop** opens its window without waiting for the session host.
- **Loom from chat:** ask the agent to find, explain and run a workflow.
- **Settings from chat:** preview a supported change, then confirm it.
- **Goal runs** keep their task, time, token and cost limits when you resume.
- **Worktree merges** are checked in a separate checkout first. Run
  `/worktree merge` from the destination branch.
- **OpenCode Go models:** discovery finds chat models and removes retired ones.
- **WrongForge step limit:** send a follow-up to continue from partial output.
- **Kanban and SDD:** board selection survives a reconnect, and task
  dependencies survive a resume.
- **Desktop confirmations:** switching sessions or projects means you must
  confirm destructive commands again.
- **WebUI file recovery:** if a file fails to load, the active tab stays
  selected when it has unsaved edits.
- **Session-only MCP servers:** stop, start or restart a server supplied through
  `--mcp-config` without changing which tools are visible.
- **Plain-HTTP fixes:** Loom in chat and VibeUI's ACP controls work when WebUI
  is opened from a LAN or Tailscale address.
- **`/sdd` precision:** task commands prefer an exact title, and `/sdd undo`
  reverts the most recent completion.
- **Desktop Loom graph:** nodes, edges and controls follow the active theme.
- **Reliable resume:** resumed conversations keep their model, worker settings,
  earlier workers and unfinished delegations, and worker messages stay out of
  the leader's context.
- **Desktop shuts down cleanly:** after the last Desktop window closes, its
  engines save their work and stop. Terminal sessions stay available.
- **New ChatGPT models sooner:** the curated model list can raise the Codex
  client version, and gpt-6.3-astra is listed for ChatGPT accounts.
- **Loom Run and Results:** choose a pipeline from **Loom → Run** in WebUI or
  Desktop, then follow its live progress and final output in **Results**.
- **Local output cap:** `wstack auth local --max-output <tokens>` limits how
  long one response from a local model can run.
- **Loom in chat:** review inputs and answer approval requests without leaving
  WebUI, Desktop, or VibeUI chat.
- **Agora in the terminal:** interactive and single-shot runs can join a
  configured Agora mesh and use its shared-work workflow.
- **Session exports:** save a searchable, self-contained HTML transcript from
  the CLI, an interactive session, or the WebUI API. Use `/fork` to branch a
  conversation without changing the original.
- **MCP and ToolFlow:** opt into strict modern MCP negotiation, background slow
  MCP calls, and customize tool signatures and examples in ToolFlow.
- **Plugin updates:** check for newer versions and read changelogs for managed
  plugins.
- **Accessibility:** `--screen-reader` switches to a plain-text REPL with no
  ANSI controls or screen clears.

See the [1.8.27 release notes](docs/releases/1.8.27.md), the
[1.8.26](docs/releases/1.8.26.md), [1.8.25](docs/releases/1.8.25.md), [1.8.24](docs/releases/1.8.24.md), [1.8.23](docs/releases/1.8.23.md), [1.8.22](docs/releases/1.8.22.md), [1.8.21](docs/releases/1.8.21.md), [1.8.20](docs/releases/1.8.20.md), [1.8.19](docs/releases/1.8.19.md), [1.8.18](docs/releases/1.8.18.md), [1.8.15](docs/releases/1.8.15.md), [1.8.14](docs/releases/1.8.14.md), [1.8.13](docs/releases/1.8.13.md), [1.8.12](docs/releases/1.8.12.md),
[1.8.11](docs/releases/1.8.11.md), [1.8.10](docs/releases/1.8.10.md),
[1.8.9](docs/releases/1.8.9.md), [1.8.8](docs/releases/1.8.8.md),
[1.8.7](docs/releases/1.8.7.md), [1.8.6](docs/releases/1.8.6.md) and
[1.8.5](docs/releases/1.8.5.md) notes, and the
[historical changelog](CHANGELOG.md).

> **New here?** Jump to [Install](#install) → [Quick start](#quick-start).
> **Already running it?** Keep current with [`wstack update`](#staying-current).

---

## Table of contents

- [Why WrongStack](#why-wrongstack)
- [How WrongStack compares](#how-wrongstack-compares)
- [Requirements](#requirements)
- [Install](#install)
- [Staying current](#staying-current)
- [Quick start](#quick-start)
- [Surfaces](#surfaces)
- [Core capabilities](#core-capabilities)
- [Configuration](#configuration)
- [Architecture](#architecture)
- [Status](#status)
- [Docs](#docs)
- [License](#license)

---

## Why WrongStack

- **It remembers your project.** **SAGE** keeps long-term memory in
  SQLite/FTS5, anchored to files, symbols, commands and commits and re-verified
  as they change.
- **A fleet that coordinates.** A Director splits work across a specialist
  roster, one project mailbox links every agent, client and worktree, and each
  role learns the practice that works in *this* repo.
- **Goals that end verified.** `/goal` loops until a locked contract passes,
  the **Brain** rules on risky calls, and Kanban cards reach Done only when
  their criteria pass.
- **Five surfaces, one engine.** REPL, TUI, WebUI, VibeUI and the
  cross-machine **HQ** share the same sessions and memory.
- **Any model, including local ones.** API keys or subscription sign-in, a
  models.dev catalog, Ollama / vLLM / LM Studio presets, and per-role routing
  with fallback chains.
- **Guarded where it counts.** Encrypted secrets and a permission policy on
  every tool call; opt-in project-root containment that neither YOLO nor a
  repo-committed config can turn off; **Chimera** reviews your diffs.

The full list is under [Core capabilities](#core-capabilities).

---

## How WrongStack compares

Most AI coding tools are either a single-agent CLI or an orchestration kit
around someone else's agent CLI. WrongStack is a complete agent written from
scratch:

| | Wrapper / orchestration-only tools | **WrongStack** |
|---|---|---|
| **Core** | Coordinates an external agent CLI | **Own kernel, provider transports and built-in tools** |
| **Memory** | Usually none, or bolted-on files | **SAGE** — code-anchored SQLite/FTS5 memory, recalled every turn |
| **Multi-agent** | Orchestrates external processes | **Native fleet + Director** with isolated budgets and one mailbox |
| **Local-only** | Needs the upstream tool and network | **Runs on localhost** with Ollama / vLLM / LM Studio presets |
| **Surfaces** | One terminal | **Five** — REPL, TUI, WebUI, VibeUI, HQ |
| **Safety** | Depends on the wrapped tool | **Per-call permission policy** and Chimera review of your diffs |

---

## Requirements

- **Standalone binary:** nothing — the executable carries its own runtime
  (Windows x64/arm64, macOS x64/arm64, Linux x64/arm64 incl. musl)
- **Development from source:** Bun ≥ 1.4.3; see the [Bun workflow](docs/bun.md)

---

## Install

### Download and verify before running

To avoid running a downloaded installer, choose a specific version on the
[releases page](https://github.com/WrongStack/WrongStack/releases). Save the
binary for your OS and CPU and the same release's `SHA256SUMS` in an empty
folder. Keep the original filename. For example, on Windows x64:

```powershell
Get-FileHash -Algorithm SHA256 .\wstack-windows-x64.exe
Get-Content .\SHA256SUMS
```

On macOS use `shasum -a 256 <filename>`; on Linux use `sha256sum <filename>`,
substituting the downloaded filename. Compare the entire hash with the entry
for that exact file. If the entry is missing or differs, stop. Only after a
match, put the binary on your PATH as `wstack` (`wstack.exe` on Windows) and
make it executable on Unix. A checksum from the same release detects download
errors; it does not independently authenticate the publisher or the installer.

### Standalone binary (recommended)

One executable per platform with the runtime, every surface and all bundled
assets inside — nothing else to install:

```bash
# macOS / Linux
curl -fsSL https://wrongstack.com/install.sh | sh
```

```powershell
# Windows
irm https://wrongstack.com/install.ps1 | iex
```

The installers download the build for your OS/CPU (musl is detected on
Linux), verify it against the release `SHA256SUMS`, and install `wstack` plus a
`wrongstack` alias into `~/.wrongstack/bin`. The musl builds need the C++
runtime (`apk add libstdc++ libgcc` on Alpine). Set `WSTACK_VERSION=1.7.1` to pin a
release or `WSTACK_INSTALL_DIR` to install elsewhere. You can also download a
`wstack-<os>-<arch>` file from the
[releases page](https://github.com/WrongStack/WrongStack/releases) and put it on
your `PATH` yourself.

On first run the binary unpacks its assets (prompts, skills, design kits,
grammars, the WebUI/HQ/VibeUI frontends) once into
`~/.wrongstack/runtime/<version>-<packId>/`.

Not available in the binary: the WebUI terminal panel, which needs the native
`node-pty` addon. The browser tool works: the binary installs Playwright on
first use into `~/.wrongstack/runtime/playwright/`. The HQ systemd installer
(`wstack hq service install`) does not support the binary; run `wstack hq`
under your own service manager instead.

The TUI is lazy-loaded behind `--tui`, so plain-REPL users pay no React/Ink cost
at startup. The browser UI and HQ are available through their
launch flags (see [Surfaces](#surfaces)).

Then just run:

```bash
wrongstack        # or the short alias: wstack
```

From a source checkout, the same built CLI can run directly on Bun:

```bash
bun run build
bun run start:bun
```

`bun run smoke:bun` verifies Bun's SQLite-backed SAGE path, heap watchdog,
WebUI server module graph, and CLI entry point. Node continues to use
`node:sqlite`; Bun selects `bun:sqlite` automatically.

To run HQ as a boot-persistent, auto-restarting systemd service with password
authentication and an optional IP/CIDR admission list, see
[HQ service](docs/hq-service.md).

---

## Staying current

Update the CLI in place from inside the tool:

```bash
wstack update                 # download + verify the latest release
wstack update --check-only    # is a newer release available?
```

`wstack update` pulls from GitHub Releases and checks the download against the
release `SHA256SUMS` before swapping the executable in place. Re-running the
install one-liner does the same thing.

Full flag reference: [CLI reference → Updating](docs/cli-reference.md#updating).

---

## Quick start

```bash
# First run — interactive auth/setup, then a launch menu on a TTY
wstack

# Add an API key or sign in with a ChatGPT/Codex subscription
wstack auth

# Skip the picker and pin a provider/model
wstack --provider anthropic --model claude-sonnet-5-5

# Require approval prompts and stop after each turn, even with saved opt-ins
wstack --no-yolo --no-autonomy

# Single-shot query (non-interactive)
wstack "explain packages/contracts/src/kernel"

# Resume a saved session
wstack --resume
```

First run walks you through authentication and model selection. No config? The
interactive provider/model picker launches automatically. Switch providers any
time at runtime with `/model`.

**New profiles start with YOLO and automatic continuation off.** WrongStack
asks before running commands and writing files, and waits for your next prompt
after each turn. Existing profiles keep their saved choices.

Use `/yolo on` to auto-approve eligible tool calls or `/autonomy auto` to let the
agent take the next step on its own. These choices are independent. Turn them
off with `/yolo off` and `/autonomy off`. For code you do not trust, use
`wstack --restricted`. See [YOLO mode](docs/yolo-mode.md).

Full flag and subcommand reference: [`docs/cli-reference.md`](docs/cli-reference.md).

---

## Surfaces

| Surface | Launch | Best for |
|---------|--------|----------|
| **REPL** | `wstack` | Fast, dependency-light terminal use |
| **TUI** | `wstack --tui` | Rich full-screen terminal with panels |
| **WebUI** | `wstack --webui` | Browser chat + tool/diff/session panels |
| **VibeUI** | `wstack --vibeui` | Focused browser coding workspace beside the full WebUI (see below) |
| **HQ** | `wstack --hq` | Cross-machine command center for a whole team |

Plain `wstack` on a TTY opens a launch menu; add `--no-menu` to go straight to the
terminal surface you used last (the TUI the first time). See [WebUI](docs/webui.md) for the browser surface details.

**WrongStack Desktop** (Desktop v2) is a native Tauri app for multiple projects
and persistent sessions. Each GitHub release carries one installer per platform
with the WrongStack engine inside it: `wrongstack-desktop-<version>-windows-<arch>-setup.exe`
(per-user, no administrator rights), `-macos-<arch>.dmg`, and `-linux-<arch>.deb` /
`.rpm`, checksummed in `DESKTOP-SHA256SUMS`. From source, `bun run desktop:v2`
starts development and `bun run desktop:v2:build` writes this machine's installer.
It has its own shell and does not load or embed the WebUI app; its project pages
(SAGE memory, Kanban, Code Atlas, office, Session Story and more) render the
same components as the WebUI from `@wrongstack/project-surfaces`, and every
screen follows the profile's display language. See
[`apps/desktop-v2/README.md`](apps/desktop-v2/README.md).

The WebUI chat and the desktop composer also run the TUI's own slash commands
(`/git`, `/commit`, `/spawn`, `/acp`, `/tuneup`, the skill and prompt libraries
and more) on the engine instead of sending them to the model; a command that
changes or deletes data asks first. `/coordinator` and `/shadow` stay in the TUI.

WebUI and VibeUI keep their host terminal compact: repeated warnings share
one row, logs and finished workers disappear after 30 seconds, and live worker
rows fit the terminal. Use `WEBUI_VERBOSE=1` for full console output.

The WebUI's **Story** button opens [Session Story](docs/session-story.md): a visual
timeline of the selected tab and its subagents, with activity charts, team
branches, replay, and recorded file, memory, and mail evidence.
Its dashboard tabs expose measured tool averages/P95 and file read/edit/write
counts, with recorded source and diff line statistics where available.
The Models tab compares provider/model reliability, measured latency and spend,
and recorded work/quality signals across the leader and its subagents.
The secondary sidebar pins Story at the top and switches it to **Back to
session** when open. Chat sidebar sections collapse and reorder by dragging,
with keyboard/touch arrow controls and saved browser layout preferences.

**VibeUI** is a focused browser coding workspace beside the full
WebUI, built with Next.js and Radix UI and served as prebuilt assets by the
same host on port 3476. It adds a queued composer with Queue / Steer / BTW,
provider and account setup, files and diff modals, a live Agents view, provider
quotas, SAGE memory with a relationship graph and Simple / Extended context
views. Cozy chat, Just chat and Studio views preserve the session and draft;
visual starters, a quick tour, an optional Stacky companion, pinned/recent file
shortcuts and richer Library and Memory explorers make work easier to navigate.
Stop-all aborts the active run and its visible workers. Terminal, browser streams
and automation editing stay in the WebUI. See
[`packages/vibeui/README.md`](packages/vibeui/README.md).

---

## Core capabilities

WrongStack is standalone-sufficient — everything below works with **no plugins
required**. Each row links to its full write-up in
[Core capabilities](docs/capabilities.md); deep reference lives in
[`docs/reference.md`](docs/reference.md).

| Capability | What you get |
|------------|--------------|
| [Tools & code intelligence](docs/capabilities.md#tools--code-intelligence) | 78 built-in tools, a SQLite/FTS5 codebase index with call-graph navigation, and [ToolFlow](docs/toolflow.md) for scripted tool batches |
| [Autonomy & goals](docs/capabilities.md#autonomy--goals) | Scheduled automation jobs, `/goal` loops governed by the Brain, project goal tracking, `/nextsteps`, YOLO/YOLO+ and `/solo` |
| [Multi-agent fleet + Director](docs/capabilities.md#multi-agent-fleet--director) | A specialist roster under a Director; each subagent has its own budget and a replayable transcript |
| [Self-improving roster agents](docs/capabilities.md#self-improving-roster-agents) | Roles learn project-specific practice per skill and load the useful parts on the next spawn |
| [TypeSafe / Jev decisions](docs/capabilities.md#typesafe--jev-decisions) | An opt-in typed decision service for skill suggestion, dispatch classification and the `jev` tool |
| [Inter-agent mailbox](docs/capabilities.md#inter-agent-mailbox) | One project-wide message plane across every client, process, session and worktree |
| [SAGE memory](docs/capabilities.md#sage--persistent-long-term-memory) | Project-local SQLite memory with code anchors, a knowledge graph, review and per-turn recall |
| [Tasks & Kanban](docs/capabilities.md#tasks--kanban--active-work-tracking) | `todo`, `plan`, `task` and durable boards with lease fencing and verified completion |
| [Spec-Driven Development](docs/capabilities.md#spec-driven-development-sdd) | Spec → acceptance criteria → linked tasks → validation against the spec |
| [Plugin ecosystem](docs/capabilities.md#plugin-ecosystem) | Managed first-party plugins, each auditable and individually disableable |
| [Providers & sign-in](docs/capabilities.md#providers--subscription-sign-in) | API-key providers, subscription sign-in, live account catalogs, local and custom endpoints |
| [Model routing & fallbacks](docs/capabilities.md#model-routing--fallbacks) | Per-role and per-phase models with automatic fallback chains |
| [HQ](docs/capabilities.md#hq--cross-machine-command-center) | A cross-machine dashboard that can steer connected clients through their guardrails |
| [CodeMap & visual views](docs/capabilities.md#codemap--visual-views) | Dependency graph, fleet topology, Office view and attributed per-file history |
| [Chimera](docs/capabilities.md#chimera--automatic-code-review) | Post-session review of changed files with severity-ranked findings |
| [Tribunal](docs/capabilities.md#tribunal--verified-changeset-review) | `/tribunal` reviews a commit, range, branch or the staged index; an independent verifier must confirm every finding |
| [WrongTrace guardrails](docs/capabilities.md#wrongtrace-guardrails--optional-sibling-daemon) | An optional daemon for file locks and provider rerouting; a no-op when absent |
| [Security & privacy](docs/capabilities.md#security--privacy) | Encrypted secrets, a permission policy on every tool call, project-root containment |
| [Token-saving mode](docs/capabilities.md#token-saving-mode) | Tiered trimming of the described tool surface and prompt |

---

## Configuration

| Scope | Location | Purpose |
|-------|----------|---------|
| Environment | env vars | Overrides and secrets injection |
| User config | `~/.wrongstack/config.json` | Providers, defaults, feature toggles |
| Project conventions | `<project>/.wrongstack/AGENTS.md` | Shared, committed repo conventions |
| Project instructions | `<project>/AGENTS.md` (or `CLAUDE.md`) | Loaded into the system prompt |
| Directory instructions | `<dir>/AGENTS.md` (or `CLAUDE.md`) | Sent once, when the agent first touches a path under `<dir>` |
| Project identity | `<project>/.wrongstack/project.json` | Repository-stable `proj_<ULID>` |

`apiKey`-like fields are auto-encrypted on first contact; plaintext keys in older
configs migrate transparently on boot. Full details:
[`docs/configuration.md`](docs/configuration.md).

---

## Architecture

```
CLI       → REPL, renderer, slash commands, subcommands
TUI       → Ink frontend (lazy-loaded behind --tui)
WebUI     → Browser UI + WS bridge (standalone or --webui)
Runtime   → Default host assembly + WrongStackPack extension composition
Kernel    → Container · Pipeline · EventBus · RunController (the 4 primitives)
Provider  → Multiple wire families, factories built from ModelsRegistry, real SSE
Models    → models.dev/api.json fetched + cached + classified
Services  → deterministic local IPC → one owner each → SQLite-backed project state
```

**Four contracts** hold the design together:

1. **Minimal kernel** — the four primitives stay small enough to read end to end.
2. **Zero non-overridable behavior** — services bound through `Container`, pipelines as middleware, all extension points in registries.
3. **Standalone sufficiency** — works with the built-in tools and no plugins.
4. **Layered, not monolithic** — every feature composes over the kernel through registries; nothing above it is load-bearing.

Full walk-through: [`docs/architecture.md`](docs/architecture.md).

---

## Status

- See the [1.8.27 release notes](docs/releases/1.8.27.md). Versions follow semver.
- Distribution: GitHub Releases only (standalone `wstack` binaries); npm packages are not published
- Full release verification: `bun run release:check` before pushing the `vX.Y.Z` release tag
- Coverage thresholds (root Vitest): ≥76% lines / ≥75% functions / ≥66% branches / ≥75% statements
- Packages and apps use TypeScript strict + `noUncheckedIndexedAccess`
- CI, dependency audit and Pages deployment are manually dispatched; pushes do not run them
- Threat model: [`SECURITY.md`](SECURITY.md)

---

## Docs

| Doc | What it covers |
|-----|----------------|
| [Getting started](docs/getting-started.md) | First session and everyday workflow |
| [Documentation index](docs/README.md) | Maintained guides and dated archives |
| [CLI reference](docs/cli-reference.md) | Launch flags, subcommands, and `wstack update` |
| [Core capabilities](docs/capabilities.md) | Tools, autonomy, fleet, memory, boards, providers, HQ and review in depth |
| [Reference](docs/reference.md) | Tools, providers, slash commands, modes, skills at a glance |
| [Project Kit](docs/project-kit.md) | Reusable project tools with schemas, verification, revisions, and execution history |
| [Slash commands](docs/slash/) | Every built-in slash command |
| [Subcommands](docs/subcommands/) | Every `wstack <subcommand>` |
| [Configuration](docs/configuration.md) | Config files, env vars, project conventions |
| [Architecture](docs/architecture.md) | Kernel primitives, pipelines, agent lifecycle |
| [Project goals](docs/architecture/project-goals.md) | Goal ownership, checkouts, progress and verification |
| [Tool workflows](docs/tools/README.md) | Language tools, codebase context and web evidence |
| [Typed client API](docs/client-api.md) | Integrating with the WebUI protocol and client |
| [SAGE memory](docs/sage/SYSTEM-REPORT.md) | Long-term memory: storage, anchors, knowledge graph, retrieval |
| [SAGE feedback lifecycle](docs/sage-feedback-lifecycle.md) | Memory Companion, validity conditions, evidence-based feedback |
| [OAuth sign-in](docs/oauth-signin.md) | Subscription authentication |
| [HQ service](docs/hq-service.md) | Always-on HQ under systemd |
| [Plugin author guide](docs/plugin-author-guide.md) | Building a plugin |
| [Director architecture](docs/director-architecture.md) | Fleet orchestration internals |
| [WrongTrace integration](docs/wrongtrace.md) | Optional daemon: guardrail hooks, file locks, proxy routing |
| [Troubleshooting](docs/troubleshooting.md) | Common issues |

---

## License

[MIT](LICENSE) © WrongStack contributors.

Contributor setup and migration dry-runs: [Bun workflow](docs/bun.md).
