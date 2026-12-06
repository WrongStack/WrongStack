/**
 * ACP CLI integration.
 *
 * `wstack acp`                  — start WrongStack as an ACP server (blocks)
 * `wstack acp list`             — list ACP agents installed on $PATH
 * `wstack acp spawn <id> <task>`      — run a task on one named ACP agent
 * `wstack acp parallel <csv> <task>`  — fan a task out to multiple agents
 *
 * DIR-2: `wstack acp` runs WrongStack as a standard-compliant ACP agent.
 * ACP clients (Zed, JetBrains, VS Code ACP extension) spawn it as a subprocess.
 * This is the correct CLI entry point to test DIR-2 against a real ACP client.
 */
import type { SubcommandHandler } from '../contracts.js';
import {
  benchACPAgents,
  doctorACPAgents,
  installACPAgent,
  listACPAgents,
  listACPSessions,
  parallelACPAgents,
  probeACPAgents,
  readACPAgentConfig,
  spawnACPAgent,
  syncACPRegistry,
} from './acp-agents.js';
import { runACPServer } from './acp-server.js';

export const acpCmd: SubcommandHandler = async (args, deps) => {
  const sub = args[0];
  // ACP terminal auth appends args to the configured launch command.
  // Support both `wstack acp auth` and `wstack acp server auth`.
  const loginIndex =
    sub === 'auth' ? 0 : (sub === 'server' || sub === 'serve') && args[1] === 'auth' ? 1 : -1;
  if (loginIndex >= 0) {
    const { authCmd } = await import('./auth.js');
    return authCmd(args.slice(loginIndex + 1), deps);
  }

  // `wstack acp serve --help` prints this help; it must not start the server.
  const wantsHelp = deps.flags?.['help'] === true || deps.flags?.['h'] === true;
  if ((!sub || sub === 'server' || sub === 'serve') && !wantsHelp) {
    return runACPServer(deps);
  }

  if (sub === 'help' || wantsHelp) {
    deps.renderer.write(`\
wstack acp — ACP (Agent Client Protocol) integration

Usage:
  wstack acp              Start WrongStack as an ACP server (blocks)
  wstack acp serve [--yolo | --mode <id>]
                        Same, starting new sessions in that mode
  wstack acp server       Same as \`wstack acp serve\`
  wstack acp list         List available ACP agents
  wstack acp clients [--json]
                        Find installed ACP clients and show WrongStack setup
  wstack acp sessions <id> [cursor] [--json]
                        List the current project's agent sessions
  wstack acp continue <id> <session-id> <task>
                        Send a turn to an existing agent session
  wstack acp fork <id> <session-id> <task>
                        Send a turn to a copy of an agent session
  wstack acp config <id>  Read an agent's model/effort options (--json supported)
  wstack acp sync         Pull the official agentclientprotocol/registry into cache
  wstack acp spawn <id> <task>
                        Spawn an ACP agent as a subagent and wait for result
  wstack acp parallel <agent-id-csv> <task>
                        Fan a task out to multiple ACP agents in parallel
                        and aggregate the results
  wstack acp probe [agent-id-csv]
                        Handshake-test agents (bounded concurrency). Defaults
                        to all installed agents.
  wstack acp doctor [agent-id-csv] [--probe]
                        Inspect ACP client install status, adapter profiles,
                        WrongStack MCP bridge readiness, and optional handshake.
  wstack acp bench [agent-id-csv] [--fs]
                        End-to-end verify each agent (handshake → prompt →
                        marker, optional fs check) and print a graded report.
                        Defaults to all installed agents.
  wstack acp help         Show this help

ACP Mode:
  When run as \`wstack acp\`. WrongStack acts as an ACP-compatible agent driven
  by your configured model provider. ACP clients (Zed, JetBrains, VS Code)
  spawn it as a subprocess and communicate over stdio JSON-RPC. Run
  \`wstack auth\` first to configure a provider, or pass \`--echo\` for a no-op
  connectivity test that needs no provider. Press Ctrl+C to stop.

  Transports:
    (default)        stdio JSON-RPC (the usual editor-spawned-subprocess mode)
    --ws[=port]      serve over WebSocket on 127.0.0.1:<port> (default 8889) —
                     full-duplex, so updates/permission prompts stream live.

  Session modes (ACP \`session/set_mode\`; the flag picks the mode new sessions start in):
    --mode default     Ask before file edits, shell commands and other gated actions
    --mode plan        Read-only: never writes files or runs commands
    --mode auto-edit   Edit project files without asking; ask before shell commands
                       and destructive actions
    --mode yolo        Act without asking, like \`wstack --yolo\`; still ask before the
                       destructive kinds and calls your deny rules forbid
    --yolo             Same as --mode yolo
  Permission requests offer allow once, always allow, reject once and always
  reject. "Always" lasts for the session and covers that tool (for example
  "Always allow file edits (write) in this session"); for a call the project
  policy still guards, such as a destructive command, it covers that exact call.

  MCP servers: the servers a client passes in \`session/new\` / \`session/load\`
  (\`mcpServers\`) are connected for that session, as \`--mcp-config\` connects
  them in the terminal. Their tools reach the model with their own descriptions,
  and each server's \`initialize\` instructions are added to the system prompt.

spawn:
  Spawns a named ACP agent (claude-code, gemini-cli, codex-cli, copilot,
  cline, goose, openhands, qwen-code, kiro-cli, opencode, mistral-vibe,
  cursor) with the given task and waits for its result.
  Example: wstack acp spawn cline "fix the login bug"

parallel:
  Runs the same task on a comma-separated list of ACP agents concurrently.
  Example: wstack acp parallel claude-code,gemini-cli,codex-cli "review this diff"
  Each agent's result is rendered under a clearly-marked header. Returns 0
  if at least one agent succeeds, 1 if all fail. Agents that aren't
  installed are skipped with a warning.
`);
    return 0;
  }

  if (sub === 'list') {
    return listACPAgents(deps);
  }
  if (sub === 'clients') {
    const { listAcpClients } = await import('../../acp-client-inventory.js');
    return listAcpClients(deps.renderer, deps.flags?.['json'] === true);
  }
  if (sub === 'sessions') return listACPSessions(args.slice(1), deps);
  if (sub === 'continue' || sub === 'fork') {
    const [, agentId, sessionId, ...task] = args;
    if (!agentId || !sessionId?.trim() || task.length === 0) {
      deps.renderer.writeError(`Usage: wstack acp ${sub} <agent-id> <session-id> <task>\n`);
      return 1;
    }
    return spawnACPAgent([agentId, ...task], deps, {
      action: sub === 'continue' ? 'resume' : 'fork',
      sessionId,
    });
  }

  if (sub === 'sync') {
    return syncACPRegistry(deps);
  }

  if (sub === 'install') {
    return installACPAgent(args.slice(1), deps);
  }

  if (sub === 'spawn') {
    return spawnACPAgent(args.slice(1), deps);
  }
  if (sub === 'config') return readACPAgentConfig(args.slice(1), deps);

  if (sub === 'parallel') {
    return parallelACPAgents(args.slice(1), deps);
  }

  if (sub === 'probe') {
    return probeACPAgents(args.slice(1), deps);
  }

  if (sub === 'doctor') {
    return doctorACPAgents(args.slice(1), deps);
  }

  if (sub === 'bench') {
    return benchACPAgents(args.slice(1), deps);
  }

  deps.renderer.writeError(`Unknown acp subcommand: ${sub}\n`);
  deps.renderer.write('Run `wstack acp help` for usage.\n');
  return 1;
};
