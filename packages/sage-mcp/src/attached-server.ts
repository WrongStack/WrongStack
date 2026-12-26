/**
 * SAGE MCP for external coding agents, attached to a running WrongStack.
 *
 * `wstack sage mcp` runs this over stdio for Claude Code, Codex, Cursor,
 * Antigravity or any MCP client. It differs from the standalone
 * `wstack-sage-mcp` binary in three ways, all on purpose:
 *
 * - **Attach-only.** It never spawns the SAGE daemon. Memory is served while a
 *   WrongStack host has the project open; otherwise every call answers with
 *   `SageProjectServerNotRunningError` and the next call tries again. Startup
 *   never fails on a missing daemon — a client marks a server that exits at
 *   launch as broken and stops calling it.
 * - **Releases the socket when idle.** An open socket counts as a daemon
 *   client, so holding it would keep the daemon alive long after every
 *   WrongStack host left. After `idleReleaseMs` without calls the socket is
 *   dropped; the next call reconnects.
 * - **Read + propose.** The read tools plus `memory_candidates` narrowed to
 *   `list`/`propose`, stamped with the caller's name.
 */
import type { MemoryPort } from '@wrongstack/contracts/types';
import { toErrorMessage } from '@wrongstack/core/utils';
import { MCPServer, type MCPServerToolHost, serveStdio } from '@wrongstack/mcp';
import { ProjectSageMemoryPort } from '@wrongstack/sage';
import { createSageMcpToolHost } from './adapter.js';
import { SAGE_MCP_INSTRUCTIONS } from './usage-guide.js';
import { SERVER_INFO } from './version.js';

export const DEFAULT_IDLE_RELEASE_MS = 30_000;

export interface AttachedSageMcpOptions {
  projectRoot: string;
  /**
   * `Sage.storage.directory` from the project's config. Part of the daemon's
   * endpoint name, so it must match what the WrongStack host passes or the
   * bridge looks for a daemon nobody runs.
   */
  directory?: string | undefined;
  /** Caller name stamped on proposals (`claude-code`, `codex`, ...). */
  origin?: string | undefined;
  idleReleaseMs?: number | undefined;
  /**
   * When true (or `WRONGSTACK_SAGE_SPAWN_IF_MISSING=1`), lazily spawns the SAGE
   * project daemon if no WrongStack host owns it yet. Defaults to false (attach-only).
   */
  spawnIfMissing?: boolean | undefined;
  log?: ((line: string) => void) | undefined;
  /** Test seams. */
  stdin?: NodeJS.ReadableStream | undefined;
  stdout?: NodeJS.WritableStream | undefined;
}

/** The pieces `serveAttachedSageMcpStdio` runs; exported for tests. */
export function createAttachedSageMcp(
  port: MemoryPort & Pick<ProjectSageMemoryPort, 'releaseConnection'>,
  opts: Pick<AttachedSageMcpOptions, 'projectRoot' | 'origin' | 'idleReleaseMs'>,
): { server: MCPServer; host: MCPServerToolHost; dispose(): void } {
  const inner = createSageMcpToolHost(port, {
    projectRoot: opts.projectRoot,
    proposals: true,
    origin: opts.origin,
  });
  const idleMs =
    typeof opts.idleReleaseMs === 'number' &&
    Number.isFinite(opts.idleReleaseMs) &&
    opts.idleReleaseMs >= 0
      ? opts.idleReleaseMs
      : DEFAULT_IDLE_RELEASE_MS;
  const MAX_TIMEOUT_MS = 2_147_483_647;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let inFlight = 0;
  let disposed = false;
  const armRelease = () => {
    if (disposed || inFlight > 0) return;
    if (timer) clearTimeout(timer);
    let remainingMs = idleMs;
    const scheduleChunk = () => {
      const chunk = Math.min(remainingMs, MAX_TIMEOUT_MS);
      remainingMs -= chunk;
      timer = setTimeout(() => {
        if (disposed || inFlight > 0) {
          timer = undefined;
          return;
        }
        if (remainingMs > 0) {
          scheduleChunk();
          return;
        }
        timer = undefined;
        try {
          port.releaseConnection();
        } catch {
          // Best-effort idle disconnect; never crash the MCP server timer.
        }
      }, chunk);
      timer.unref?.();
    };
    scheduleChunk();
  };

  const host: MCPServerToolHost = {
    listTools: () => inner.listTools(),
    async callTool(name, args, callOptions) {
      if (disposed) {
        return { content: 'SAGE MCP host is disposed', isError: true };
      }
      if (timer) clearTimeout(timer);
      inFlight++;
      try {
        return await inner.callTool(name, args, callOptions);
      } finally {
        inFlight--;
        armRelease();
      }
    },
  };
  const server = new MCPServer({
    host,
    serverInfo: { name: 'wrongstack-sage', version: SERVER_INFO.version },
    instructions: SAGE_MCP_INSTRUCTIONS,
    resourceProvider: {
      listResources: () => [
        {
          uri: 'sage://project/brief',
          name: 'SAGE Project Memory Brief',
          description: 'High-signal architectural decisions, gotchas, and conventions from SAGE.',
          mimeType: 'application/json',
        },
      ],
      readResource: async (uri, callOpts) => {
        if (uri !== 'sage://project/brief') return null;
        const res = await host.callTool(
          'memory_search',
          { query: 'architecture decisions conventions gotchas', limit: 10 },
          callOpts,
        );
        const text = typeof res.content === 'string' ? res.content : JSON.stringify(res.content);
        // A failed query must reach the client as a JSON-RPC error, never as
        // error prose served under the resource's application/json mime type.
        if (res.isError) throw new Error(text);
        return [{ uri, mimeType: 'application/json', text }];
      },
    },
  });
  return {
    server,
    host,
    dispose: () => {
      disposed = true;
      if (timer) clearTimeout(timer);
      timer = undefined;
    },
  };
}

export async function serveAttachedSageMcpStdio(opts: AttachedSageMcpOptions): Promise<void> {
  const log = opts.log ?? ((line: string) => process.stderr.write(`${line}\n`));
  const spawnIfMissing =
    opts.spawnIfMissing ?? process.env['WRONGSTACK_SAGE_SPAWN_IF_MISSING'] === '1';
  const port = new ProjectSageMemoryPort({
    projectRoot: opts.projectRoot,
    ...(opts.directory ? { directory: opts.directory } : {}),
    spawnIfMissing,
    clientId: `sage-mcp-${opts.origin ?? 'client'}-${process.pid}`,
  });
  const attached = createAttachedSageMcp(port, opts);
  try {
    // One probe so the client's server log says whether memory is live. Never
    // fatal: WrongStack may simply be opened after the client started.
    try {
      await port.initialize();
      log(`wrongstack-sage: attached to the SAGE daemon for ${opts.projectRoot}`);
    } catch (error) {
      log(`wrongstack-sage: ${toErrorMessage(error)} Serving anyway; calls retry.`);
    }
    port.releaseConnection();
    const handle = serveStdio(attached.server, {
      ...(opts.stdin ? { stdin: opts.stdin } : {}),
      ...(opts.stdout ? { stdout: opts.stdout } : {}),
    });
    await handle.done;
  } finally {
    attached.dispose();
    await port.dispose();
  }
}
