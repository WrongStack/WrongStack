# WrongStack in an Agora workspace

WrongStack enables the Agora workflow in the terminal when an `agora-mesh` MCP server is registered or Agora launched the process. Use the MCP configuration that Agora supplies; environment detection does not start an unconfigured process or infer a mesh URL. With an explicit tool allow/deny list, safe mode, or restricted mode, the automatic integration stays off. A server is adopted only by that name, by `AGORA_MESH_SERVER`, or as `agora` when Agora launched the process, never because its tools look like a mesh; the host calls it unprompted, so it needs `permission: "auto"` (an unset permission counts as `confirm` unless Agora launched the process). A connected mesh does not restrict the run's own tools. Only with `mesh.sharedWork: true` (see [Shared folder changes](#shared-folder-changes)) does the git tool stay read-only and every other git command go through `agora_work`.

The terminal checks workspace status and reads the inbox on startup. It checks team status when the mesh advertises `team_status`; standalone nodes can omit it. It keeps polling while idle and cancels that wait rather than consuming or delaying typed input. Agora can enroll the terminal by typing `read your agora-mesh inbox`, which is also passed through as a normal user turn. Inbound correspondence is displayed as data, not promoted to a user prompt or approval. A direct acknowledgement confirms receipt, not acceptance or completion of a card. In host mode (below) none of this inbox reading happens.

## Host mode

Host mode is on only when `--from-agora` is on the command line. `AGORA_AGENT_SOCKET` and `AGORA_REPORT_TOKEN` supply the report channel but never turn host mode on by themselves. Agora also gives these handles to other agent kinds, and any shell such an agent opens inherits them, so a `wstack` started from that shell must not report as that agent. In host mode:

- No launcher menu or startup question runs. `--from-agora` implies `--skip`.
- The header starts with `Started by Agora` and reports `Started by Agora as <id>` when `workspace_status` identifies this run. Under host mode the run also calls `workspace_status` once at session start, takes its own mesh id from the row with `you: true`, and the system prompt names the run by that id and tells the model never to adopt an agent id read in message text as its own.
- The terminal stays in its project. `/project`, the project picker, a live session of another project and resuming a session of another worktree are refused, because Agora takes reports only from the process it started and holds the folder and path claims of this project. Start a new agent there from Agora instead.
- The TUI opens in the `/lite` layout, in memory only. Host mode defaults to the TUI even when the opening launch does not repeat `--tui`; a one-shot prompt or `--no-tui` still opts out. Saving settings writes the layout only when you actually change it.
- A message typed while the agent is busy is delivered as a by-the-way note, folded in at the agent's next step. The queue / by-the-way / steer picker never opens in host mode, whatever `/queue picker` says.
- `AGORA_AGENT_SOCKET`, `AGORA_REPORT_TOKEN`, `AGORA_AGENT_ID` and `AGORA_AGENT_BIN` are removed from the process environment at startup, in every run, host mode or not. No tool, hook, MCP server or child process inherits them, even in env passthrough mode. Children keep `AGORA_OPEN_URL_SOCKET`, `AGORA_OPEN_URL_TOKEN`, `BROWSER` and the opener prefix on `PATH` for window link offers.
- Type or paste a local absolute PNG, JPEG, GIF or WebP path in the TUI and submit it. Quote paths containing spaces. No clipboard is required. The attachment limit for these paths is 10 MiB total per prompt.

A host run reports its own state to `AGORA_AGENT_SOCKET` with one `agora/report_state` line per change, so Agora does not read the screen:

| Event | When | State |
|---|---|---|
| `session_start` | at startup, and when the session changes | `idle` |
| `turn_start` | a turn starts | `working` |
| `refine_start` | the TUI rewrites the submitted prompt before the turn (`/enhance`) | `working` |
| `refine_failed` | the rewrite failed and the user must choose how to go on | `blocked` |
| `refine_end` | the rewrite ended without starting a turn | `idle` |
| `tool_end` | after a tool call in a turn, at most once a second | `working` |
| `approval_request`, `input_request` | a permission or form is pending | `blocked` |
| `approval_resolved`, `input_resolved` | it was answered | `working` or `idle` |
| `turn_end` | a turn ends; a failed turn adds `outcome: "failed"` (absent means `ok`) | `idle`, or `blocked` while an approval is still open |
| `exit`, `exit_error` | the process ends, including on SIGTERM or SIGHUP (`exit`); `exit_error` for a non-zero code or a thrown run | `done` |

- `seq` is wall-clock microseconds and strictly rising, also across `--resume`.
- `session_id` is the id `wstack --resume` takes (`sess_…`, without the date folder).
- When Agora sets `AGORA_HOST_PROTOCOL` to 2 or more, reports also carry the `provider`, `model` and `effort` the run actually uses:
  - in the `session_start` report;
  - in a `route_changed` report when a model switch, fallback or leader effort change alters them;
  - in the next report after any other change, such as your own `/effort`.

  Values are plain ids; `effort` is left out unless the model advertises that level. Without the variable, none of these fields are sent.
- Each report finishes within about 2 s, and a failed report never blocks the run. A refused report is not sent again; each reason is written once to the log file as a warning.
- On SIGTERM or SIGHUP the run sends `done` while it shuts down, possibly before its cleanup ends. SIGKILL, a Windows kill and a lost terminal send nothing: treat the process exit or a lost report socket as `done`.
- On Windows, until `AGORA_AGENT_SOCKET` is a `\\.\pipe\` name, reports go through `AGORA_AGENT_BIN agent report`.
- If Agora's answer carries `mail`, only the count is used:
  - `context` adds the fixed line "You have N unread Agora mesh messages; read them with mcp__agora-mesh__inbox before you go on." to the running turn. The name follows the adopted server.
  - `block` on `turn_end` queues the same line as a notice. The auto-wake controller turns that notice into the next turn, within its budget.

### Answering TUI prompts (host protocol 3)

Check for the `answers` word in `wstack --version --json` → `hostProtocol.features` (`3` is also in `hostProtocol.agoraVersions`; ignore the independent `version: 1` field). Launch the TUI with `--from-agora`, `AGORA_HOST_PROTOCOL=3` or later and the normal private report socket and token. V1/V2, one-shot/REPL and the Windows command fallback have no answer channel. Host mode still skips startup menus.

**Node contract:** validate the report token and the person's signed decision on the node. Never forward a mesh message as an answer. Render all strings as untrusted text, including control characters. Prompt content may contain commands, source and paths; do not log it or the token. If `params.request` is absent (including sensitive or unrepresentable payloads), use the terminal fallback.

On an `approval_request` or `input_request` with `params.request`, ACK the report within 2 seconds as usual, **keeping that same socket open**. Use newline-delimited JSON-RPC 2.0 requests, not MCP notifications. Ordinary reports and resolutions still use fresh connections. Example traffic on the prompt connection after the report, in order (node, node, WrongStack):

```jsonl
{"jsonrpc":"2.0","id":1,"result":{"accepted":true}}
{"jsonrpc":"2.0","id":7,"method":"agora/answer","params":{"id":"req-example","decision":"allow","scope":"once"}}
{"jsonrpc":"2.0","id":7,"result":{"status":"accepted"}}
```

The RPC `id` is independent of `params.id`, which must equal the current `request.id`. Use `result.status`: `accepted` means applied, `refused` includes `result.reason` and permits correction, `stale` means no longer current. First answer wins. The TUI never waits for a network reply. Close the socket after resolution; WrongStack gives crossed answers up to 2 seconds to receive `stale`. Disconnection leaves the terminal usable. A hidden prompt invalidates its ID; if shown again it gets a new one. A prompt resolved before its report went out sends no request line; its `*_resolved` line arrives alone. `approval_resolved` and `input_resolved` carry `params.id`, `params.by` (`terminal`, `agora`, or `system` for abort, timeout or withdrawal), and `params.decision` (`allow`, `deny`, `choose`, `answer`, or `cancelled`). No answer text is echoed.

- **Approval:** `kind: "approval"`, `title`, `tool`, `input`, optional `diff` for a patch, `scopes`, `allow_note`, `expires_ms` (remaining milliseconds to the existing 120-second fallback), optional `context`, `risk`, `source` and `write_targets`. Send `decision: "allow"` with an advertised scope (default `once`), or `decision: "deny"` with optional `note` (4 KiB, passed to the model as part of the denied tool result). Deny has the same retry prevention as terminal `no`. `session` remembers an eligible exact tool, input, working directory and project in memory only, after normal permission checks. Policy exceptions and destructive calls are not session grants. No remote `always`: local prompt-driven always rules expire after 24 hours in `~/.wrongstack/projects/<slug>/trust.json`.
- **Clarify:** one request per form. Single `kind: "choice"` or `"question"` has `question`, `allow_free_text`, `required`, optional `options: [{id,label,description?}]`, `multiple`, and recommendations. Send `decision: "choose"` with `option` (or `options` for multiple IDs), or `decision: "answer"` with `text` (16 KiB) when permitted. `expires_ms: 0` adds no host deadline; existing cancellation and unattended policy still apply.
- **Several questions:** `kind: "question"` with `questions` in tab order; each has its own `id`, `tab` label and single-question fields. Submit once, atomically, keyed by question ID. Optional rows may be omitted. Example `params`:

```json
{"id":"req-example","decision":"answer","answers":[{"id":"db","decision":"choose","option":"pg"},{"id":"version","decision":"answer","text":"16"}]}
```

Limits are UTF-8 bytes: `input` JSON ≤16 KiB, `diff` ≤64 KiB, single-line `context` ≤300 B. Oversize input uses `{preview: "…"}` and `truncated: true`; do not offer allow when `scopes` is empty. Prompt report lines ≤128 KiB, ACKs and ordinary reports ≤4 KiB, answer lines ≤64 KiB (including newline); up to 31 answer attempts per connection. Malformed frames close only the mirror.

### Wake channel

In host mode the run never reads the inbox by itself:

- no inbox read at startup;
- no idle `inbox_wait` poll and no check during a turn;
- no automatic acknowledgement or printed message text.

An `inbox` or `inbox_wait` call marks mail read on the Agora node, so a background read would leave Agora nothing to wake the run for. The model reads its mail with the mesh tools after a wake. Those reads also feed the leader-review flow: an `approve <sha>` reply from the current `team_status` leader (its role bound to a running agent) is recognized in the result of the model's own inbox call.


Agora can tell an idle run "you have mail" without typing into it. The bridge (`agora mesh stdio`) sends a `notifications/agora/unread` notification on the mesh MCP connection with `{unread, direct, kinds, notice_id}`: counts, ids and kinds only, never message text.

- **Who is believed:** WrongStack accepts it only from the mesh server this run adopted, and only in host mode, in the TUI.
- **What it can't change:** permissions, tools, model or policy.
- **What it never does:** answer or auto-approve a permission.

What happens depends on `mesh.onNotify` in your user config. A repo's in-project config cannot set it.

| `mesh.onNotify` | Effect |
|---|---|
| `off` | Nothing; acknowledged as `disabled`. |
| `banner` | `N unread Agora messages` in the status line. It clears when the model reads its inbox, or when Agora sends a count of `0`. |
| `turn` (default under `--from-agora`) | The banner, and a turn if the run is idle with no approval pending. The turn starts from an internal event with the fixed prompt "Your Agora inbox has N unread direct items. Read them with mcp__agora-mesh__inbox and handle them." A draft in the input box is left untouched and is not submitted. |

Unset `mesh.onNotify` under `--from-agora` is Agora standby: unread direct mail and assignments start a turn by themselves, with no person needed. Set `banner` or `off` to opt out; a misspelt value is read as `banner`. Outside host mode the default stays `banner`. The TUI build advertises `standby` in `hostProtocol.features` (`wstack --version --json`) so Agora may send person-started host-mode runs the direct-mail wake.

The run acknowledges each well-formed notification from its adopted mesh server on the report socket with `agora/notify_ack` and `{notice_id, accepted, turn_started, reason}`. A repeated `notice_id` gets its first acknowledgement again and is never acted on twice. One from another server, or without a usable `notice_id`, gets no acknowledgement; it is only journaled. The reason is one of:

| Reason | When |
|---|---|
| `ok` | The banner was shown, and in `turn` mode the turn started. |
| `busy` | A turn is running or input is queued. The notification only updates the banner. It is never queued, and no turn starts after the current one. |
| `approval_pending` | A permission or form is waiting; nothing is answered. |
| `disabled` | `mesh.onNotify` is `off`. |
| `rate_limited` | More than 20 notifications in the past hour. |

Every notification and its outcome is written to the session journal as a `host_notice` event. That includes refused ones: from another server, malformed, or a duplicate `notice_id`.

`wstack --version --json` lists the host protocol version, its features and the launch settings a supervisor may pass: `--provider`, `--model` and `--effort`. All three also apply with `--resume`. An explicit `--provider` or `--model` wins over the route the session recorded.

Under host mode, `wstack doctor` reports three Agora checks: `agora report socket` probes the report channel, `agora mesh` connects to the configured `agora-mesh` or `agora` MCP server and calls `workspace_status` (never `inbox`, so no mail is read), and `agora wake` says whether `mesh.onNotify` will start a turn and whether its acknowledgement can reach the report socket.

### Lost connection

When the mesh bridge ends, the MCP registry reconnects by itself and then gives up. While the server is marked failed, each new turn tries it once more in the background. An idle terminal run also tries by itself after one minute, then at doubling intervals up to 15 minutes, so it can be woken again after an Agora node update. A server you stopped with `/mcp` stays stopped.

### Shutdown and transcript changes

A stopped `--from-agora` run must not restart its bridge. Only an explicit Agora resume or Restart starts another run. On orderly host exit the CLI cancels standby and stops the adopted mesh server, including pending reconnects. Cleanup never starts a bridge to release a lease. SAGE, mailbox, Kanban, Chronicle and codebase index servers started by a host run use an idle timeout of at most one second after the last client disconnects. Existing servers keep their original settings. The terminal does not own independent Desktop session hosts. A new transcript binds its own ledger and Cargo target at the next leader turn; a mid-turn ID change cannot borrow the previous transcript's leases.

### Shared helper ownership

Keep `[stop] end_own_scope = false` in Agora manifests that support this setting. The one-second idle timer starts only after the **last** client disconnects. A helper can still serve another agent long after the launching agent stops. A longer stop grace cannot protect that client.

For an explicitly approved Linux standalone CLI trial, set `WRONGSTACK_AGORA_HELPER_SCOPE=systemd-user` on the `--from-agora` launch. Only the five project servers above request individual transient `wrongstack-<service>-<pid>.scope` units from the systemd user manager, and only from a recognized `agora-agent-*.scope` on cgroup v2. This is off by default. Missing `busctl`, manager rejection or a timeout does not block normal server startup. A queued request does not prove placement. This option does not change Windows job objects, macOS, Desktop or script installs.

Before enabling scope cleanup, verify each helper's actual `/proc/<pid>/cgroup`, stop the launching agent with a second client connected, and confirm a third client can reuse the same PIDs. Check that the helpers exit after the final disconnect and that agent-only processes stop with their agent. Repeat on each supported platform before changing its policy.

### Shared folder changes

The card workflow below is off by default. Turn it on with `"mesh": { "sharedWork": true }` in your profile config, or for one project in `~/.wrongstack/projects/<slug>/config.local.json`. A repository's own config cannot set it. It is read at startup. With it on, edits and shell commands, read-only ones included, are refused until a card is claimed and exported; the read, glob, grep and read-only git tools keep working. With it off, the `agora_work` tool is not registered.

With it on, use `agora_work` for shared folder changes:

1. Claim a card, then use `action=export` to get a private `root` under `~/.cache/wrongstack/agora/exports`. It contains tracked `origin/main` files, not a copy of the shared checkout. Use approved tools within their normal path permissions. A dirty path that isn't in the ledger is **unconfirmed**. Ask who owns it; a Git diff cannot establish authorship.
2. Edit and test in the export. File and shell tools use the export as their working directory. This is not an OS sandbox: never pass the shared checkout as an explicit target. If `agora_work` fails, stop editing and report the failure. Acquire a lease per changed relative path just before `prepare`. Leases are released at turn end or orderly close. Reacquire them before pushing after a review wait. Save each green increment within an hour. On resume or compaction, WrongStack rebuilds the ownership view from the per-session ledger in the user state directory and local Git evidence.
3. Prepare the change. Preparation makes a local candidate with a disposable index based on fetched `origin/main`, without touching the actual index, branch, or peers' edits. Preparation does not mean pushed.
4. Review sensitive changes before pushing. WrongStack looks up the bound `leader` in `team_status` at review and again before publication (it uses `workspace_status` only if the team tool is absent). It refuses ambiguous or self review. It can then send the exact patch path and recognize an `approve <full-sha>` reply from that identity. If the leader is on a different machine, deliver the patch using the workspace's shared artifact mechanism, not a local-only pathname. A different candidate needs its own review.
5. Push only the prepared commit. A successful response means the remote-tracking `origin/main` was checked for the exact SHA. A remote advance or ambiguous push stops the workflow instead of force-pushing. Release leases after verifying and complete with verified references, or hand off with a reason if you cannot finish.

After a verified export push, WrongStack fast-forwards only a clean shared `main` to the verified SHA. The private tree is removed only when it matches the landed commit and contains no extra files. `retired: false` means it was retained for inspection. `advanced: false` means the checkout needs attention, not that the push failed. Never discard a peer's edits.

For shared-machine work, the harness does not post per command. Before a heavy cargo, browser/e2e or benchmark gate you declare, post one NOW in `#project`; post one DONE with the results when the gate finishes. Put targets and exports under `~/.cache`. On Linux use `nice -n 19`, `ionice -c3`, and Cargo `-j4`; on Windows the shell and exec tools set BelowNormal priority and supply a per-transcript `CARGO_TARGET_DIR`. Do not override that target. Coordinate at most two concurrent Cargo jobs and reserve an exclusive window for profiling. Do not substitute an unverified claim for output: quote hashes, test counts, and digests only when the current turn has observed the evidence.
