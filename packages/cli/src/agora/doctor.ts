import * as fs from 'node:fs/promises';
import { createConnection } from 'node:net';
import type { Config, MCPServerConfig } from '@wrongstack/contracts/types';
import { resolveMcpServerConfig } from '@wrongstack/core/infrastructure';
import { MCPClient } from '@wrongstack/mcp';
import type { AgoraHost } from './host-protocol.js';
import { resolveWakeMode } from './host-wake.js';

export type AgoraDoctorStatus = 'ok' | 'warn' | 'fail';

export interface AgoraDoctorCheck {
  name: string;
  status: AgoraDoctorStatus;
  detail: string;
}

interface ProbeResult {
  ok: boolean;
  error?: string | undefined;
}

export interface AgoraDoctorOptions {
  host: AgoraHost;
  config: Pick<Config, 'mcpServers' | 'mesh'>;
  cwd: string;
  platform?: NodeJS.Platform | undefined;
  /** Test seams. */
  socketProbe?: ((path: string, timeoutMs: number) => Promise<ProbeResult>) | undefined;
  fileExists?: ((path: string) => Promise<boolean>) | undefined;
  meshProbe?:
    | ((name: string, server: MCPServerConfig, cwd: string) => Promise<ProbeResult>)
    | undefined;
}

const PROBE_TIMEOUT_MS = 1_500;
const MESH_TIMEOUT_MS = 5_000;
/** Must match host-report.ts: Windows uses the socket directly only for a pipe name. */
const WINDOWS_PIPE = /^\\\\[.?]\\pipe\\/i;

function probeReportSocket(path: string, timeoutMs: number): Promise<ProbeResult> {
  return new Promise((resolve) => {
    let settled = false;
    const socket = createConnection({ path });
    const finish = (result: ProbeResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.destroy();
      resolve(result);
    };
    const timer = setTimeout(() => finish({ ok: false, error: 'connection timed out' }), timeoutMs);
    timer.unref?.();
    socket.once('connect', () => finish({ ok: true }));
    socket.once('error', (err) => finish({ ok: false, error: err.message }));
  });
}

async function fileExists(path: string): Promise<boolean> {
  try {
    await fs.access(path);
    return true;
  } catch {
    return false;
  }
}

function findMeshServer(
  servers: Record<string, MCPServerConfig> | undefined,
): { name: string; server: MCPServerConfig } | undefined {
  if (!servers) return undefined;
  for (const name of ['agora-mesh', 'agora']) {
    const entry = servers[name];
    if (!entry || entry.enabled === false) continue;
    const server = resolveMcpServerConfig(name, entry);
    if (server) return { name, server };
  }
  return undefined;
}

async function probeMesh(name: string, server: MCPServerConfig, cwd: string): Promise<ProbeResult> {
  const signal = AbortSignal.timeout(MESH_TIMEOUT_MS);
  const startupTimeoutMs = Math.min(server.startupTimeoutMs ?? MESH_TIMEOUT_MS, MESH_TIMEOUT_MS);
  const requestTimeoutMs = Math.min(server.requestTimeoutMs ?? MESH_TIMEOUT_MS, MESH_TIMEOUT_MS);
  let client: MCPClient | undefined;
  try {
    client = new MCPClient({
      name,
      transport: server.transport,
      command: server.command,
      args: server.args,
      env: server.env,
      url: server.url,
      headers: server.headers,
      bearerTokenEnv: server.bearerTokenEnv,
      startupTimeoutMs,
      requestTimeoutMs,
      cwd,
      allowPrivateNetworks: server.allowPrivateNetworks,
      passthroughEnv: server.passthroughEnv,
    });
    await client.connect();
    // workspace_status is read-only and does not mark mail read (unlike inbox).
    const result = await client.callTool('workspace_status', {}, { signal, tasks: false });
    if (result.isError) return { ok: false, error: 'workspace_status returned an error' };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  } finally {
    await client?.close().catch(() => {});
  }
}

/**
 * Non-invasive Agora host checks for `wstack doctor`: the report channel is
 * reachable, the configured mesh server answers `workspace_status` (never
 * `inbox`, which would mark mail read), and the wake path is enabled and can
 * acknowledge its outcomes.
 */
export async function agoraDoctorChecks(options: AgoraDoctorOptions): Promise<AgoraDoctorCheck[]> {
  const checks: AgoraDoctorCheck[] = [];
  const platform = options.platform ?? process.platform;
  const socketProbe = options.socketProbe ?? probeReportSocket;
  const hasFile = options.fileExists ?? fileExists;
  const meshProbe = options.meshProbe ?? probeMesh;
  const { socket, token, agentBin } = options.host;

  let reportOk = false;
  if (!socket || !token) {
    checks.push({
      name: 'agora report socket',
      status: 'fail',
      detail: 'AGORA_AGENT_SOCKET and AGORA_REPORT_TOKEN are required',
    });
  } else if (platform === 'win32' && !WINDOWS_PIPE.test(socket)) {
    if (!agentBin) {
      checks.push({
        name: 'agora report socket',
        status: 'fail',
        detail: 'Windows non-pipe report channel needs AGORA_AGENT_BIN',
      });
    } else if (await hasFile(agentBin)) {
      reportOk = true;
      checks.push({
        name: 'agora report socket',
        status: 'ok',
        detail: `command fallback ready: ${agentBin}`,
      });
    } else {
      checks.push({
        name: 'agora report socket',
        status: 'fail',
        detail: `AGORA_AGENT_BIN not found: ${agentBin}`,
      });
    }
  } else {
    const probe = await socketProbe(socket, PROBE_TIMEOUT_MS);
    if (probe.ok) {
      reportOk = true;
      checks.push({ name: 'agora report socket', status: 'ok', detail: `reachable: ${socket}` });
    } else {
      checks.push({
        name: 'agora report socket',
        status: 'fail',
        detail: `cannot reach ${socket}${probe.error ? ` (${probe.error})` : ''}`,
      });
    }
  }

  let meshOk = false;
  const mesh = findMeshServer(options.config.mcpServers);
  if (!mesh) {
    checks.push({
      name: 'agora mesh',
      status: 'fail',
      detail: 'no enabled agora-mesh or agora MCP server in config',
    });
  } else {
    const probe = await meshProbe(mesh.name, mesh.server, options.cwd);
    if (probe.ok) {
      meshOk = true;
      checks.push({
        name: 'agora mesh',
        status: 'ok',
        detail: `connected: ${mesh.name} (workspace_status ok)`,
      });
    } else {
      checks.push({
        name: 'agora mesh',
        status: 'fail',
        detail: `cannot probe ${mesh.name}${probe.error ? `: ${probe.error}` : ''}`,
      });
    }
  }

  const mode = resolveWakeMode(options.config.mesh?.onNotify, true);
  if (mode === 'off') {
    checks.push({ name: 'agora wake', status: 'warn', detail: 'disabled by mesh.onNotify=off' });
  } else if (mode === 'banner') {
    checks.push({
      name: 'agora wake',
      status: 'warn',
      detail: 'banner only; set mesh.onNotify=turn (or unset under --from-agora) to start turns',
    });
  } else if (!meshOk) {
    checks.push({
      name: 'agora wake',
      status: 'fail',
      detail: 'turn mode is set but the mesh connection failed, so no wake can arrive',
    });
  } else if (!reportOk) {
    checks.push({
      name: 'agora wake',
      status: 'warn',
      detail: 'turn mode is ready, but notify_ack needs the report socket',
    });
  } else {
    checks.push({
      name: 'agora wake',
      status: 'ok',
      detail: 'turn mode: a direct unread wake starts an idle turn and acks over the report socket',
    });
  }

  return checks;
}
