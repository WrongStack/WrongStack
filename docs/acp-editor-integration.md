# Connecting WrongStack to a real ACP editor

This guide covers driving WrongStack **as an ACP agent** from a real editor
(Zed, JetBrains, a VS Code ACP extension, or any ACP-v1 client), plus a
manual verification checklist for each functional capability. For the reverse
direction — WrongStack **as a client** driving other agents — see
[`docs/subcommands/acp.md`](./subcommands/acp.md).

The protocol checks in [`packages/acp/COMPLIANCE.md`](../packages/acp/COMPLIANCE.md)
cover package tests, independent official SDK peers, subprocess cancellation
over stdio, and WebSocket behavior. The editor checklist below covers
model-backed responses, permissions, and other editor features.

---

## 1. Prerequisites

`wstack acp clients` lists locally detected editors and ACP clients with
instructions and configuration snippets for each. Use `--json` for a
machine-readable inventory. The same check runs in the CLI welcome flow
and Desktop **Quick setup**. Discovery reads installation markers and leaves
editor settings alone. Start with the echo agent below to check the connection
from your editor before choosing a model.

```bash
wstack auth            # configure a model provider (or log in from the editor, below)
wstack acp --echo      # optional: no-provider connectivity smoke (echo agent)
```

`wstack acp` starts even when no provider is configured. It answers
`initialize` and advertises its login methods; until a provider exists every
`session/new`, `load`, `resume` and `fork` answers `auth_required` (-32000),
which editors turn into a login prompt:

| Method id | Type | What the editor does |
|---|---|---|
| `wrongstack-auth` | `terminal` | Offered when the client announces `auth.terminal` (or the legacy `_meta["terminal-auth"]`). The editor relaunches the agent with `auth` appended (`wstack acp auth`) in a terminal, then reconnects. |
| `wrongstack-config` | `agent` (default) | Always offered. `authenticate` succeeds when the configured provider initializes. |

Until provider initialization succeeds, the server retries with updated
settings. A login finished in another terminal can take effect without a
restart. On stdio and WebSocket, `logout` signs out the ACP connection and
requires `authenticate` again before a new turn or session.

`wstack acp --echo` answers the protocol but runs a no-op turn — use it to
confirm an editor can *connect and handshake* before involving a model.

---

## 2. Transports

| Mode | Command | When to use |
|------|---------|-------------|
| **stdio** (default) | `wstack acp` | The normal path — the editor spawns it as a subprocess and talks JSON-RPC over stdin/stdout. |
| **HTTP** | (programmatic: `new WrongStackACPServer({ transport: 7788 })`) | Custom buffered POST transport, not standard Streamable HTTP. No live callbacks or mid-turn streaming. |
| **WebSocket** | `wstack acp --ws[=port]` (default `127.0.0.1:8889`) | Remote / manual testing. Full-duplex: `session/update` and permission prompts stream live during a turn. Origin-guarded for loopback safety. |

---

## 3. Editor configuration

### Zed

Until WrongStack is listed in the [ACP registry](https://agentclientprotocol.com/get-started/registry)
(where Zed's **Install from Registry** finds it), add it as a custom agent in
`~/.config/zed/settings.json`:

```jsonc
{
  "agent_servers": {
    "WrongStack": {
      "type": "custom",
      "command": "wstack",
      "args": ["acp"],
      "env": {}
    }
  }
}
```

Then pick **WrongStack** as the agent in Zed's agent panel. Zed spawns the
subprocess and speaks ACP v1 over stdio. `dev::OpenAcpLogs` shows the wire.

### JetBrains IDEs

AI Assistant reads custom agents from `~/.jetbrains/acp.json`:

```jsonc
{
  "agent_servers": {
    "WrongStack": { "command": "wstack", "args": ["acp"], "env": {} }
  }
}
```

Pick it from the AI Chat mode selector. JetBrains does not run ACP agents
inside WSL.

### Visual Studio Code and Insiders

Install **ACP Client** (`formulahendry.acp-client`). Open the ACP Client
view from the Activity Bar. Use **ACP: Add Agent Configuration** or merge
this entry into the editor's user settings. [ACP Client extension](https://marketplace.visualstudio.com/items?itemName=formulahendry.acp-client)

```json
{
  "acp.agents": {
    "WrongStack": { "command": "wstack", "args": ["acp"] }
  }
}
```

Use the absolute executable path from `wstack acp clients` if the editor
cannot find `wstack` on its PATH. Select **WrongStack** in the ACP Client
view to connect. To test the connection before configuring a provider,
set `"args": ["acp", "--echo"]` and send a message from the chat panel.
**ACP: Show Protocol Traffic** shows the session and prompt responses.

On Windows, VS Code **1.147.0** and VS Code Insiders **1.127.0-insider**
both connected to WrongStack **1.7.26** using ACP Client **0.2.0**. Each
opened an ACP session and completed a prompt submitted from the editor's
chat panel in echo mode.

Both editors also completed a turn using the standard `wstack acp` launch.
WrongStack sent the prompt to a keyless, OpenAI-compatible HTTP test
provider on the loopback interface. The editors rendered the streamed
assistant reply and received `end_turn`.

### Generic ACP client

Any ACP-v1 client that spawns a subprocess works with the same shape:

- **command**: `wstack` (or the absolute path to your build's bin)
- **args**: `["acp"]`
- **transport**: stdio, newline-delimited JSON-RPC 2.0

The agent advertises this in its `initialize` response:

```jsonc
{
  "protocolVersion": 1,
  "agentCapabilities": {
    "loadSession": true,
    "promptCapabilities": { "image": true, "audio": false, "embeddedContext": true },
    "mcpCapabilities": { "http": true, "sse": true },
    "sessionCapabilities": { "close": {}, "list": {}, "delete": {}, "resume": {}, "fork": {} }
  },
  "agentInfo": { "name": "wrongstack", "title": "WrongStack", "version": "…" },
  "authMethods": [
    // only when the client announced terminal login
    { "id": "wrongstack-auth", "name": "Run wstack auth", "type": "terminal", "args": ["auth"] },
    { "id": "wrongstack-config", "name": "Use WrongStack provider settings" }
  ]
}
```

Modes and config options come back in the `session/new` (and `load`, `resume`,
`fork`) responses, not in `initialize`.

### Model picker

Every session carries a `model` config option with `category: "model"`, which
editors show as their model selector. It lists the same models as `/model`: the
providers with a usable credential, their models from the catalog, grouped by
provider, without the providers and models switched off in settings. A value is
`<provider>/<model>` (split at the first slash, so `openrouter/anthropic/claude-x`
works). `session/set_config_option` stores the choice; the next prompt runs on
it, built the way `/model` builds a provider. If that provider cannot be built
the prompt fails with the reason rather than quietly using the old model. The
choice is saved with the session and restored on `session/load` while the model
is still offered. It does not change the default model in your config. Models
that support reasoning effort also expose `thought_level`; changing the model
refreshes the available effort choices.

### Slash commands

Once a session opens, WrongStack sends the editor its slash commands
(`available_commands_update`): the commands of the WrongStack terminal that run
without a terminal, such as `/git`, `/init`, `/security`, `/tuneup`,
`/permissions`, `/plugin`, `/acp`, the skill and prompt commands and the hunt
commands. Editors show them in their `/` menu. If the catalog changes, the
agent sends the updated list after a completed turn. Typing `/git status` runs the
command and shows its output instead of sending the text to the model; a
command that prepares a task (`/bughunt`, `/prompt …`) then runs that task as
the next model turn. Commands that start background workers (`/spawn`,
`/delegate`, `/director`, `/supervisor`, `/ensemble`) are not offered over
ACP. Commands that only read (`/git`, `/gitcheck`, `/tuneup`'s report,
`/permissions rules`, `/plugin list`, the hunt and prompt commands, …) run at
once. In Plan mode the agent refuses other slash commands without opening a
permission prompt. In other modes those commands ask through the editor's
permission prompt and do nothing when you cancel. That includes `/permissions allow`,
`/plugin install` and `/tuneup fix`: a prompt can be written by a model as well
as by you, so nothing that writes your settings or files runs unasked. A
command's exchange stays in the conversation: it is replayed on load and the
model sees it on the next turn.

Hunt commands, the performance commands and the prompt library use the same
bundled dataset as the terminal. The ACP agent also exposes the `skill` tool
when skills are enabled. Command aliases such as `/ratchet` and `/checkup`
use the same permission rules as their canonical commands.

Use the editor's session controls for ACP conversations. `/tree` uses the
local WrongStack journal, and `/panel` requires the WrongStack plugin UI.
ACP companion links in the editor are scoped to the open ACP session.

ACP streams assistant replies as standard text. Todo changes are sent live as
a checklist. Clients that advertise `plan` also receive the session's saved
plan as a separate Markdown document. Follow-up suggestions are disabled in
ACP sessions.

On duplex transports, `clarify` opens a form when the client advertises
`elicitation.form`. Otherwise the question is sent in chat and the turn ends
so the user can reply in the next prompt. Form answers stay separate from
tool permissions, including in YOLO modes.

Clients that advertise `subagents` receive live child sessions for delegated
work and `/acp` workers. Repeated turns in an ACP companion reuse its child
session while the parent conversation is open. `session/load` restores child
labels and recent output, without resending previous live tool activity.

The model can call `delegate` inside an ACP session. Workers apply the
editor session's permission policy after their own restrictions. This also
covers permission requests sent by external ACP workers. If a background
worker finishes after the turn ends, the editor can send another prompt to
continue with its result.

### Session modes and permissions

WrongStack offers a Session Mode selector in `configOptions`. Clients can
change it with `session/set_config_option`. Clients that use
`modes.availableModes` and `session/set_mode` see the same current mode.

| Mode id | Name | Gated tool calls |
| --- | --- | --- |
| `default` | Default | Asks before file edits, shell commands and other gated actions. |
| `plan` | Plan | Read-only: refuses writes and commands without asking. |
| `auto-edit` | Auto-edit | Edits project files unasked; asks before shell commands and destructive actions. |
| `yolo` | YOLO | Acts unasked, like `wstack --yolo`; still asks before the destructive kinds and calls your deny rules forbid. |
| `yolo-plus` | YOLO+ | Uses the host's YOLO+ policy. Explicit deny rules still apply. |

`auto-edit` and `yolo` use the same project policy as `wstack --yolo` (trust and
directory deny rules, `autonomy.yoloConfirm`, the locked destructive kinds), so
whatever that policy would still confirm comes to the editor as a permission
request. A mode changed during a turn applies to the turn's next tool call.
`wstack acp serve --yolo` or `--mode <id>` picks the mode new sessions start
in. YOLO+ is offered only when the host explicitly starts the process with
`--yolo-plus` or `--mode yolo-plus`. The profile's YOLO+ preference does not
upgrade a plain YOLO session. A loaded session keeps its saved mode while it
is still offered.

Every permission request offers `allow_once`, `allow_always`, `reject_once` and
`reject_always`. "Always" lasts for the session and covers the tool, named in
the option ("Always allow file edits (write) in this session"); for a call the
project policy still guards, such as a destructive command, "Always allow" covers
that exact call only.

### Client-supplied MCP servers

The stdio, HTTP and SSE servers in `mcpServers` (`session/new`, `session/load`,
`session/fork`) are connected for the session with their command, args and
env, as `--mcp-config` connects them in the terminal. Their tools reach the
model with the descriptions from `tools/list`, and each server's `initialize`
`instructions` are added to the system prompt under "MCP server instructions"
(the terminal does the same for `--mcp-config` servers).

A client that advertises `clientCapabilities.fs.{readTextFile,writeTextFile}`
and/or `terminal: true` lets WrongStack operate on the **editor's** filesystem
and terminal (see §5).

---

## 4. Manual smoke without an editor

### stdio (no provider needed)

From a WrongStack checkout, run the built-server smoke test:

```bash
bun run --filter @wrongstack/acp smoke
```

Expect: an `initialize` result, a `session/new` result with a `sessionId`,
then a `session/prompt` result with `stopReason: "end_turn"`.
The harness reads the returned session ID before sending the prompt. For a
manual connection to `wstack acp --echo`, do the same; a hardcoded placeholder
session ID will be rejected. Normal editor use should launch `wstack acp` after
`wstack auth`, without `--echo`.

### Built CLI with an isolated model fixture

```bash
bun run --filter @wrongstack/acp build
bun run --filter @wrongstack/runtime build
bun run --filter @wrongstack/cli build
bun packages/cli/tests/acp-cli-built-smoke.mts
```

The official ACP SDK drives the built `wstack acp` process over stdio. The
smoke verifies command discovery, read-only execution, rejection of an editor
permission request, Plan-mode denial without a permission request, routing to
the selected model, and restoring mode, model and effort after a process restart.
It uses a temporary profile, temporary project and loopback model fixture; it
does not need a model account or change editor settings. Use the checklist
below to verify how a particular editor renders these features.

### WebSocket

```bash
wstack acp --ws=8889            # terminal 1 (real agent; sessions need a provider from `wstack auth`)
wstack acp --ws=8889 --echo     # no-provider connectivity test over WS
```

Connect a WebSocket client to `ws://127.0.0.1:8889` and send the same
JSON-RPC frames (one JSON object per WS message). Because WS is full-duplex,
you'll see `session/update` notifications arrive *while* the turn runs.

---

## 5. Verification checklist

Run each against a real editor (or the WS manual path) once a provider is
configured. ✅ = expected behavior.

### Handshake & sessions
- [ ] **initialize** — editor connects; agent returns `protocolVersion: 1` and the capabilities above.
- [ ] **session/new** — a fresh session id is returned with the current mode in `modes`. Without a provider it answers `auth_required` and the editor offers login.
- [ ] **session/prompt** — a simple "say hi" returns `agent_message_chunk`(s) then `stopReason: end_turn`.
- [ ] **session/cancel** — interrupting a long turn yields `stopReason: cancelled` promptly.
- [ ] **session/load after restart** — stop and restart `wstack acp`, then `session/load` a prior id: the conversation history is replayed back to the editor **and** the agent resumes the model context (a follow-up prompt remembers the earlier turns), restored from the durable session store.

### Tool streaming (B1)
- [ ] Ask for a change that uses tools (e.g. "read package.json and summarize"). The editor shows **tool-call cards** (`read`, `edit`, `bash`, …) with live `in_progress → completed` status — not just a final text blob.
- [ ] An edit surfaces a **diff** in the tool card.

### Permission (B2)
- [ ] A side-effecting tool (file write / shell command) triggers a **permission prompt in the editor** (`session/request_permission`) before it runs.
- [ ] Approving lets it proceed; rejecting stops it. Read-only tools (read/search/fetch) run without a prompt.

### Client filesystem / terminal (B3)
- [ ] With the editor advertising `fs` capabilities, file reads/writes go through the **editor's** buffers (unsaved edits are visible to the agent), not a stale on-disk copy.
- [ ] With `terminal: true`, `bash`-style tools run in the **editor's** terminal.

### Client-supplied MCP servers
- [ ] Pass `mcpServers` with `session/new` (stdio, `http`, or `sse` — the agent
      advertises `mcpCapabilities: {http: true, sse: true}`). The server's tools
      appear to the model as `mcp__<server>__<tool>` for that session only, and
      the child process is stopped on `session/close`.
- [ ] A malformed entry does not fail the session: the agent connects the rest
      and reports what it skipped as an `agent_message_chunk`.
- [ ] `session/fork` inherits the parent's servers; passing a new `mcpServers`
      array on `fork` / `load` / `resume` replaces the set.

### Slash commands and session options
- [ ] In a disposable project, open the editor's `/` menu and run `/git status`. The result is a command response, not a model answer.
- [ ] In Default mode, request a write with `/init` and reject it in the editor. Verify that no project instructions file was created. Switch to Plan and repeat; it is refused without asking, while `/git status` still works.
- [ ] Choose a model that exposes Reasoning Effort, select a value, and reopen the conversation with the editor's session controls. The model, effort and mode are restored as long as they are still offered.
- [ ] The editor's model selector lists your configured providers' models, the session's model selected.
- [ ] Picking another model and sending a prompt answers from that model (the reply names it, or the provider's usage view shows it).

### Multimodal (B5)
- [ ] If the editor + your model support vision, attaching an image to a prompt reaches the model (the agent advertises `promptCapabilities.image: true`).

---

## 6. Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| Editor can't connect | `wstack` not on PATH / wrong bin | Use the absolute path to your built CLI in the editor config. |
| Editor asks to log in / `session/new` returns `auth_required` (-32000) | no provider configured yet | Use the editor's login button (runs `wstack acp auth`), or run `wstack auth` in any terminal and retry; no agent restart needed. |
| No tool cards, only final text | client not rendering `tool_call` updates | Confirm the editor is an ACP-v1 client that renders tool calls; check it's not using a legacy/draft ACP build. |
| File edits ignore unsaved buffers | client didn't advertise `fs` caps | Enable the editor's ACP filesystem capability; otherwise the agent uses local disk (correct on the same machine, just buffer-unaware). |
| WS connection rejected (1008) | cross-origin | The WS server is loopback-only and rejects foreign `Origin` headers; connect from a non-browser client or same origin. |
| `session/load` returns "not found" after restart | persistence dir mismatch | History persists under the project's wstack data dir (`paths.projectDir/acp-sessions`, i.e. `~/.wrongstack/projects/<hash>/acp-sessions`); restart from the **same project root** so the hash matches. |

---

## 7. What's validated vs. what this checklist adds

Already covered by automated tests (see `COMPLIANCE.md`):
- every method answered with a spec-shaped response (wire compliance);
- our client ↔ our server interop over a JSON round-trip (in-process loopback);
- the WebSocket transport over a real socket (runtime smoke);
- no regressions across the full CLI suite.

This checklist adds the one thing automation here can't: a **third-party
editor's** interpretation of our wire. File any divergence you find against the
relevant capability above.
