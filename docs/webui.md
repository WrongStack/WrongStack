# Web UI

The Web UI (`@wrongstack/webui`) is a React + Radix + Tailwind frontend backed by
a Node `ws` server that drives the same agent kernel as the CLI and TUI.

> **HQ command center (separate app):** the multi-client dashboard and control
> plane served by `wstack --hq` is a distinct Next.js app under
> [`packages/hq-next/`](../packages/hq-next/) (Phase 5 of the
> [HQ Command Center 2026-07 plan](archive/plans/hq-command-center-2026-07.md)).
> It is **not** the same code as the per-session WebUI described below —
> the WebUI lives next to one session, the HQ aggregates telemetry from
> every WrongStack client in the project.

Launch it with the canonical `wstack --webui` command. The browser UI and terminal
REPL share the **same** live agent/session, which is useful for pair-programming or
watching tool output in a richer view.

Click **Story** in the session tab bar for [Session Story](session-story.md):
parallel subagent timelines, activity density, team branches, replay, file and
memory evidence, and scoped mail activity for the selected tab.
Overview, Timeline, Models, Tools, Files, and Team tabs keep the dashboard focused;
Tools reports measured timings and Files reports operation/line evidence.
Models compares provider reliability, latency, token/cache/cost coverage, and
recorded tool/task/verification/loop signals across the leader and subagents.

The secondary left menu keeps **Story** fixed above its scrolling content and
switches it to **Back to session** while the dashboard is open. In the chat
panel, each section can be collapsed by its heading and reordered by dragging
its grip. The grip also supports ↑/↓ keys, and arrow buttons work on touch
screens. Section order and open/closed choices persist in this browser.
Collapsing a section keeps its live workspace subscriptions mounted.

## Host terminal

The WebUI and VibeUI host terminal keeps a compact status panel in place.
Leader statistics share the session row. Active workers appear first, with at
most three child rows per session (including any overflow notice), further
limited by terminal height. Finished, stopped, cancelled, and failed workers
disappear from this panel 30 seconds after finishing; their session history
remains available in the browser.

At most three recent log messages appear above the panel. Repeated messages
update one row with a count, long messages fit on one line, and each message
disappears 30 seconds after its latest occurrence, even while all sessions are
idle. This also applies to HQ connection warnings.

`WEBUI_LOGS=1` includes informational logs in the CLI host's recent-message
window. `WEBUI_VERBOSE=1` (or `WRONGSTACK_WEBUI_VERBOSE=1`) restores full,
append-only console output. Redirected/non-TTY output also retains the full
console stream.

## Ports

The Web UI uses a **single shared HTTP/WebSocket port**. The HTTP server serves the
built React app and accepts WebSocket upgrades on the same listener.

| Port | Env var | Default | Purpose |
|---|---|---|---|
| HTTP + WebSocket | `WEBUI_PORT` / `PORT` | `3456` | serves the React app, `/api/*`, and WS upgrades |

This is one listener, not paired HTTP and WebSocket listeners. The standalone
runtime resolves only `httpPort` and attaches its `WebSocketServer` to the HTTP
server (`packages/webui-server/src/server/server-runtime.ts`). The CLI-embedded
runtime likewise sets `wsPort = httpPort` and constructs the WebSocket server
with `{ server: httpServer.server }` when the frontend is available
(`packages/cli/src/webui-server.ts`). `--ws-port` and `WS_PORT` remain compatibility
aliases for this same shared port; they do not configure a second listener.

Bind host is `WEBUI_HOST` / `WS_HOST` (default `127.0.0.1`). In the
[CLI launch menu](cli/launch-menu.md), the host prompt shows the Tailscale
connection status and available addresses. Choose **Tailscale only** to bind
the listener to the detected address. The direct CLI equivalent is
`wstack --webui --host tailscale`. For LAN and Tailscale access, choose
**All interfaces** or pass `--host 0.0.0.0`. Remote HTTP, API, and WebSocket
access requires the access token.

The frontend derives the WebSocket URL from the page origin in the normal same-port
case. Behind a tunnel or reverse proxy, the browser-facing URL can differ from the
local bind address. Set `WEBUI_PUBLIC_URL` / `--webui-public-url` for the HTTP URL
printed to the user, and `WEBUI_PUBLIC_WS_URL` / `--webui-public-ws-url` when the
browser must connect to a different WebSocket URL.

With a wildcard bind, the ready banner shows the listener address and a usable
loopback URL for the host browser. Open the listed Tailscale URL from a peer.
Check the announced port if an existing WebUI already occupies the requested port.

### Provider sign-in from another device

Some providers redirect to a localhost OAuth callback after browser sign-in.
When the browser runs on another device, that callback reaches the browser's
device. If the sign-in tab shows a connection error, copy the full URL from its
address bar and submit it in the provider card in WebUI. Keep the original URL,
including its query parameters. The WebUI bind and public URL options configure
WebUI access. The OAuth strategy still supplies the provider's callback URL.
Providers that display a device code can be approved in a browser directly.

For Codex, choose **ChatGPT / Codex (device code)** in provider sign-in.
Open the verification page and enter the displayed code on either device.
The WebUI finishes sign-in when OpenAI confirms approval.

### Running multiple instances

The shared port **auto-advances** to the next free port if the requested one is taken,
so you can start several instances without picking ports by hand:

```bash
cd /path/A && wstack --webui         # → http/ws 3456
cd /path/B && wstack --webui         # → http/ws 3457 (auto)
cd /path/C && wstack --webui         # → http/ws 3458 (auto)
```

Each instance:

- serves HTML whose browser WebSocket connection targets that same instance;
- boots against its own `cwd` (project-scoped sessions/goal/config);
- registers itself in the instance registry (below).

To pin ports instead (e.g. behind a reverse proxy), set the shared port explicitly and
disable auto-advance:

```bash
wstack --webui --webui-host 0.0.0.0 --webui-port 8080 --webui-token "$WEBUI_TOKEN"
WEBUI_STRICT_PORT=1 wstack --webui --webui-port 8080   # fail loudly if taken
```

## Running-instance registry

Every live instance records itself in **`~/.wrongstack/webui-instances.json`** so you
can see which port is open for which project:

```jsonc
{
  "version": 1,
  "instances": [
    { "pid": 12345, "httpPort": 3456, "host": "127.0.0.1",
      "projectRoot": "/path/A", "projectName": "A",
      "startedAt": "2026-06-05T09:12:00.000Z", "url": "http://127.0.0.1:3456" }
  ]
}
```

The registry records running WebUI instances for tooling and diagnostics. A listing
is formatted like this:

```text
Running WebUI instances (2):

  • http://127.0.0.1:3456  ·  pid 12345
      project: A  (/path/A)
      since:   2026-06-05T09:12:00.000Z
  • http://127.0.0.1:3457  ·  pid 23456
      project: B  (/path/B)
      since:   2026-06-05T09:14:30.000Z
```

The registry is **self-healing**: every register/unregister/list operation prunes
entries whose PID is no longer alive, so a crashed instance that never unregistered is
cleaned up on the next call. Writes are atomic. Instances launched via
`wstack --webui` share this registry.

## CLI flags & env vars

| Canonical invocation / flag | Effect |
|---|---|
| `wstack --webui` | start the server |
| `--webui-host <h>` / `--host <h>` | bind address, `tailscale` for the detected Tailscale address, or `0.0.0.0` for all interfaces |
| `--webui-port <n>` | shared HTTP + WebSocket port |
| `--ws-port <n>` | legacy alias for the shared port |
| `--webui-token <t>` | fixed access token/password instead of a random process token |
| `--webui-public-url <url>` | browser-facing HTTP URL for tunnels/proxies |
| `--webui-public-ws-url <url>` | browser-facing `ws://` or `wss://` URL for tunnels/proxies |
| `--webui-require-token` | require the token even on loopback binds |
| `--open` / `WEBUI_OPEN=1` | open the browser after the server is ready |

| Env var | Default | Effect |
|---|---|---|
| `WEBUI_PORT` / `PORT` | `3456` | shared HTTP + WebSocket port |
| `WS_PORT` | unset | legacy alias for the shared port |
| `WEBUI_HOST` / `WS_HOST` | `127.0.0.1` | bind host (`0.0.0.0` for LAN) |
| `WEBUI_TOKEN` | random | fixed access token/password |
| `WEBUI_PUBLIC_URL` | unset | browser-facing HTTP URL for tunnels/proxies |
| `WEBUI_PUBLIC_WS_URL` | unset | browser-facing `ws://` or `wss://` URL for tunnels/proxies |
| `WEBUI_REQUIRE_TOKEN` | unset | `1` requires token auth even on loopback binds |
| `WEBUI_STRICT_PORT` | unset | `1` disables port auto-advance (fail on conflict) |
| `WEBUI_OPEN` | unset | `1` opens the browser on start |

## Security

- The server binds loopback by default. **Loopback bind** keeps the existing local
  dev ergonomics and does not require a token.
- For public tunnels that connect to a local loopback port, set
  `WEBUI_REQUIRE_TOKEN=1` or `--webui-require-token`; otherwise the server sees the
  tunnel daemon as a local client.
- On a non-loopback bind, the HTTP UI, `/api/*` routes, and WebSocket upgrade all
  require the access token. A random per-process token is generated unless you set
  `WEBUI_TOKEN` / `--webui-token`.
- The printed URL includes `?token=...` for first load. The frontend exchanges it
  for an HttpOnly `ws_token` cookie via `/ws-auth`, then removes the token from the
  browser address bar. Browser WebSocket auth uses the cookie, not URL-token auth.
- DNS-rebinding defense: the WS upgrade rejects non-loopback `Host` headers; the HTTP
  responses set a strict CSP whose `connect-src` allows the loopback WS port and the
  current request host's WS/WSS port.
- Inbound WS frames are size-capped and per-connection rate-limited.

### Remote access examples

```bash
# Tailscale/LAN: expose the shared HTTP/WebSocket port on the machine's Tailscale IP.
WEBUI_TOKEN="$(openssl rand -hex 16)" wstack --webui --webui-host 0.0.0.0 --webui-port 8080 --webui-token "$WEBUI_TOKEN"
```

Cloudflare Tunnel or another reverse proxy can keep WrongStack bound to loopback and
publish only the tunnel endpoints:

```bash
export WEBUI_TOKEN="$(openssl rand -hex 16)"
WEBUI_REQUIRE_TOKEN=1 \
WEBUI_PUBLIC_URL=https://wrongstack.example.com \
WEBUI_PUBLIC_WS_URL=wss://wrongstack.example.com/ws \
wstack --webui --webui-host 127.0.0.1 --webui-port 8080 --webui-token "$WEBUI_TOKEN"
```

Example `cloudflared` ingress:

```yaml
ingress:
  - hostname: wrongstack.example.com
    service: http://127.0.0.1:8080
  - service: http_status:404
```

Then open `https://wrongstack.example.com?token=<WEBUI_TOKEN>`. The frontend exchanges
the token for the HttpOnly cookie and then connects back to the same origin using a
WebSocket upgrade on the shared listener. If your proxy requires an explicit WS route,
route it to the same local service, for example `wss://wrongstack.example.com/ws` →
`http://127.0.0.1:8080`.
The equivalent all-flags form is:

```bash
wstack --webui \
  --webui-host 127.0.0.1 --webui-port 8080 \
  --webui-token "$WEBUI_TOKEN" --webui-require-token \
  --webui-public-url https://wrongstack.example.com \
  --webui-public-ws-url wss://wrongstack.example.com/ws
```

## UI surfaces

### Checkpoint recovery

Select a checkpoint to preview its prompt and the range of listed checkpoints and file snapshots. A path may appear more than once. Choose **Files only**, **Conversation only** or **Both**, then **Confirm restore**. Back or Escape before confirmation changes nothing. File restoration can overwrite local edits. If a file fails to restore, the WebUI keeps the conversation; inspect the workspace for partial changes.

Stop active runs first. If the journal changed, reopen the timeline to review it again. The WebUI requires a server that confirms mode support and a stable journal revision. The revision covers history, not unsaved edits or later workspace changes.

### Review architecture decisions

Open **ADRs** in the workspace dock to see pending proposals first. The badge counts
proposals, not failed checks. Read the scope, constraints and checks before entering
a review reason. If the record changed, select **Open current revision** and review
it again. Accepting a replacement retires its predecessor in the same transaction.

On an accepted record, **Run checks** inspects the declared file conditions.
**No checks configured** means manual review is needed. A blocked read is not a
pass. See [the ADR guide](architecture-decisions.md) for `/adr check`, permissions
and what happens when an agent tries to finish with an unresolved check.

### Inventory

`ViewRouter.tsx` renders exactly one main view at a time; `VIEWS` in
`src/stores/ui-store.ts` is the single source of truth for the list, and
`src/lib/view-navigation.ts` partitions it into the three buckets below (a
compile-time assertion fails the build if a view belongs to none of them).

**Side panels** — an activity-bar icon that opens a panel *and* steers the main
area. `Ctrl`/`⌘` + the listed digit toggles each one.

| Panel | Digit | Paired main view |
|---|---|---|
| Session | 1 | `chat` |
| Files | 2 | `files` (Monaco editor) |
| Changes | 3 | `changes` (diff + worktree lanes tab) |
| Mailbox | 4 | `mailbox` |
| Skills | 5 | `skill` |
| Design Studio | 0 | `design-gallery` |

**Standalone main views** — their own bar icon (overflowing into the "…" menu on
short viewports); selecting one collapses the side panel.

| View | What it is |
|---|---|
| `roster` | Agent Roster: catalog, live fleet, self-learning, office map |
| `sddhub` | Spec-Driven Development hub: Requirements Intake, Wizard, board, and specifications |
| `kanban` | Task board, inspector, verification and contract graph |
| `goal` | My Goals: project runs, phase timeline and task board |
| `codemap` | Code Atlas graph, relations and live activity overlay |
| `techstack` | Dependency inventory, findings and remediation plans |
| `chronicle` | Session chronicle metrics, facets and query dashboard |
| `prompts` | Prompt journal and prompt library |
| `chimera` | Chimera post-session review reports |
| `memory` | SAGE memory manager (+ vector memory as its third lens) |
| `settings` | Settings panel (lives in the "…" utilities menu, not the bar) |

**My Goals** lists executable runs across the project. Filter by session or
search by title or ID. Selecting a run changes which board receives detailed
updates; it does not stop the previous run. A run owned by another terminal
is read-only here. Use that terminal to pause or stop it. If a board edit
reports a revision conflict, reload the saved run before applying the edit again.

An authorized Kanban launch returns the board ID and Goal ID together. That
confirms the run was accepted, not that any task passed. The first phase mirrors
back to the source board. Inspect the Goal for blockers and final verification.
See [recovery and budgets](goal-pause-resume-stage-reporting.md) and
[project ownership](architecture/project-goals.md).

**Unlisted views** — no bar affordance; reached from the command palette
(`Ctrl`/`⌘`+K), a deep link, or another view's action.

| View | Opened by |
|---|---|
| `intake` | palette / deep link (redirects to SDD Hub's Requirements tab) |
| `context` | palette → "Context Dashboard" |
| `sessions` | session list / `F10` |
| `session-inspect` | drill-down from a session row |
| `setup` | first-run provider setup, palette |
| `analytics` | palette |
| `debug` | palette, context-breakdown drill-down |
| `refresh-debug` | palette |

Chat and the workspace dock stay **mounted for the session lifetime** and are
parked (`inert`, out of flow) while another view is in front — the transcript,
scroll position and unsent draft survive a trip to Files or Kanban.

### Notable behaviours

- **Office shortcut and version** — the building icon stays visible at the top
  right in calm/full chrome and the mobile header. It opens Agent Roster's
  Office Map tab, which contains the Agents Office and Topology views. The
  runtime version appears beside the project name on desktop and directly
  below it on mobile; an available update also shows the latest version.

- **Theme** — the workbench topbar (`WorkbenchTopbar`) carries a single
  sun/moon button that flips between light and dark. The stored preference is
  tri-state (`light | dark | system`) and lives in `ThemeProvider`, which
  resolves `system` against `prefers-color-scheme`; the button toggles against
  the *resolved* mode, and `system` is selected from Settings rather than from
  the topbar. The design system ("Operator Workbench") is defined entirely in
  `src/index.css` as HSL channel triplets consumed through `hsl(var(--token))`
  (Tailwind 4 bridges them into utilities via its `@theme` block), so both modes
  stay in lockstep: Manrope for interface text, Space Grotesk for display, IBM
  Plex Mono for code and data; warm paper with precise ink in light against warm
  graphite with cream ink in dark; signal pink as the primary signal
  (`--primary`, which also drives `--ring` and `--running`) with `--brand-orange`
  as the secondary one, alongside the semantic `success` / `warning` / `info` /
  `destructive` roles. Geometry is deliberately square — every `--radius-*` token
  is `0`. An optional palette layer (`data-palette` on `<html>`, applied by
  `ThemeProvider`, entries in `src/lib/palettes.ts`) re-points only the
  brand-signal tokens and leaves the neutral surfaces shared. Connection health
  appears in the topbar and as the dismissible `ConnectionBanner`, not as a
  sidebar LED. Components consume the semantic tokens only;
  `tests/lib/theme-color-boundaries.test.ts` enforces that.
- **Settings / Model Routing** — Settings exposes the same durable model controls
  as the CLI: fallback chain, named fallback profiles, favorite models,
  smart-fallback auto toggle, and `modelMatrix` routing for role/phase/`*`
  subagents. The route selector lists `*`, every catalog phase, and every agent
  role; the target field stays free-form because it can be a bare model,
  `provider/model`, fallback profile name, or blank when the route only
  overrides runtime controls.
  Per-route reasoning mode, effort, and preserve fields are persisted under
  `modelMatrix[route].modelRuntime.reasoning`, so a role can inherit the leader
  model while using its own reasoning budget. The WebUI server persists these
  prefs to config and applies them to the live agent config.
- **Plan / todos** — the sidebar renders the backend's live `todos.updated`
  snapshot as a progress rail (amber while a task is in flight, green at 100%)
  with the in-progress task highlighted.
- **Live fleet roster** (`FleetPanel`) — during a multi-agent run the leader's
  spawned subagents appear as a collapsible strip of cards above the chat, each
  showing the nickname, model, live `L{iter} · {tools} tools · ${cost}` counters,
  current tool, a context-fill bar, self-extension count, and terminal
  status/error. It's driven by a `subagent.event` WS stream that the server
  flattens from the kernel's `subagent.*` catalog (spawn → task → per-tool → periodic summary → completion)
  and reduced in `useFleetStore`. The panel self-hides when no fleet is running,
  so solo sessions are unaffected.
- **Context-aware code completion** — Monaco completion providers in
  `src/components/CodeEditor.tsx` send `completion.request` frames for supported
  code languages. The shared handler (`packages/webui-server/src/server/completion-handlers.ts`) merges
  three sources in order: LSP (`lsp_completion`, when the plugin/tool is active),
  a short JSON-only provider call, and the WrongStack codebase index. Client and
  server both gate LLM usage so low-value typing stays local; member access (`.`)
  and semantic prefixes such as `findBy`, `create`, `getUser`, and `setStatus`
  can use the provider. Unsaved editor content is included for LSP completion when
  the buffer is reasonably sized, so the language server sees the live Monaco
  document instead of only the file on disk.

## Internals (for contributors)

- Shared backend: `packages/webui-server/src/server/index.ts` (`startWebUI`), the
  `@wrongstack/webui-server` package (extracted in PR #018b). The old
  `@wrongstack/webui/server` back-compat subpath has been **removed** —
  `@wrongstack/webui` exports only `.` and `./types`, and every backend import
  goes to `@wrongstack/webui-server` directly.
- Wire contract: `@wrongstack/webui-protocol` — the message-type registry, the
  envelope decoder, the connection FSM and the shared replay projector. Both
  browser surfaces and the server import it; neither browser package imports
  the server.
- Canonical launcher: `packages/cli/src/webui-server.ts` (`runWebUI`) — reuses
  `createHttpServer`, `findFreePort`, `openBrowser`, and the instance registry
  from `@wrongstack/webui-server` so the static-serve / port / meta injection
  logic lives in one place.
- Message routing: one chain, two hosts. `route-family-dispatcher.ts` walks 26
  route families in order; the standalone server builds their handler tables in
  `routes.ts`, and the CLI-embedded host builds the same families against its
  live agent in `embedded-message-router.ts`.
- Static serve + optional WS URL `<meta>` injection + CSP: `packages/webui-server/src/server/http-server.ts`.
- Free-port discovery: `port-utils.ts`. Instance registry: `instance-registry.ts`.
  Browser opener: `open-browser.ts`. Frontend WS-URL resolution: `src/lib/ws-client.ts`.
- Completion trigger/cache heuristics: `src/lib/completion.ts`. Completion WS
  types: `src/types.ts`. The WebUI server routes `completion.request` through
  the shared handler.
