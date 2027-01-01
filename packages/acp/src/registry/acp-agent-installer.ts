/**
 * Safe installer for missing ACP coding agents.
 *
 * Security contract:
 *   - Only executes structured `AcpAgentInstallSpec` recipes derived from the
 *     bundled catalog or validated official ACP registry entries.
 *   - Never passes untrusted strings to a shell; uses `spawn` with argv arrays
 *     (and `buildWin32CmdShimInvocation` on Windows for `.cmd` shims like `npm`).
 */

import { spawn } from 'node:child_process';
import { treeKill } from '@wrongstack/core/utils/tree-kill';
import { buildWin32CmdShimInvocation } from '../win32-cmd.js';
import { type DiscoverAcpAgentsOptions, discoverAcpAgents } from './acp-agent-discovery.js';
import { canonicalAcpAgentId, isSelfAcpAgentId } from './agent-ids.js';
import { resolveAcpCommandPath } from './agent-on-path.js';
import type { AcpAgentInventoryEntry } from './contracts.js';

export interface InstallAcpAgentOptions extends DiscoverAcpAgentsOptions {
  readonly timeoutMs?: number;
  readonly spawnProcess?: typeof spawn;
}

export interface InstallAcpAgentResult {
  readonly ok: boolean;
  readonly id: string;
  readonly command?: string;
  readonly output: string;
  readonly error?: string;
  readonly entry?: AcpAgentInventoryEntry;
}

const DEFAULT_INSTALL_TIMEOUT_MS = 180_000;

export async function installAcpAgent(
  rawId: string,
  opts: InstallAcpAgentOptions = {},
): Promise<InstallAcpAgentResult> {
  const id = canonicalAcpAgentId(rawId.trim().toLowerCase());
  if (!id || isSelfAcpAgentId(id)) {
    return {
      ok: false,
      id: id || rawId,
      output: '',
      error: isSelfAcpAgentId(id)
        ? 'WrongStack is already the active host and does not need installation as an external ACP client.'
        : 'Invalid ACP agent id.',
    };
  }

  const inventory = discoverAcpAgents(opts);
  const existing = inventory.find((item) => item.id === id);
  if (!existing) {
    return {
      ok: false,
      id,
      output: '',
      error: `Unknown ACP agent "${id}". Run /acp sync to refresh the official registry.`,
    };
  }

  if (existing.quarantineReason && !existing.configured) {
    return {
      ok: false,
      id,
      output: '',
      error: `${existing.displayName} is quarantined upstream: ${existing.quarantineReason}`,
      entry: existing,
    };
  }

  const spec = existing.install;
  if (!spec || spec.method === 'manual' || !spec.command) {
    return {
      ok: false,
      id,
      output: '',
      error: `${existing.displayName} requires manual installation: ${spec?.hint ?? existing.docs}`,
      entry: existing,
    };
  }

  const env = opts.env ?? process.env;
  const platform = opts.platform ?? process.platform;
  const resolvePath =
    opts.resolveCommandPath ?? ((command: string) => resolveAcpCommandPath(command, env, platform));
  const resolvedInstaller = resolvePath(spec.command);
  if (!resolvedInstaller) {
    return {
      ok: false,
      id,
      output: '',
      error: `Installer "${spec.command}" was not found on PATH. Run manually: ${spec.hint}`,
      entry: existing,
    };
  }

  const args = [...(spec.args ?? [])];
  const rawTimeout = opts.timeoutMs;
  const timeoutMs =
    typeof rawTimeout === 'number' && Number.isFinite(rawTimeout) && Math.floor(rawTimeout) > 0
      ? Math.min(Math.floor(rawTimeout), 2_147_483_647)
      : DEFAULT_INSTALL_TIMEOUT_MS;
  const spawnProcess = opts.spawnProcess ?? spawn;
  const runResult = await new Promise<{ code: number | null; output: string; error?: string }>(
    (resolve) => {
      let settled = false;
      let combined = '';
      const finish = (res: { code: number | null; output: string; error?: string }) => {
        if (settled) return;
        settled = true;
        resolve(res);
      };

      const shim =
        platform === 'win32' && !/\.(?:exe|com)$/i.test(resolvedInstaller)
          ? buildWin32CmdShimInvocation(resolvedInstaller, args)
          : null;
      const child = spawnProcess(shim?.command ?? resolvedInstaller, shim?.args ?? args, {
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
        env,
        ...(shim ? { windowsVerbatimArguments: shim.windowsVerbatimArguments } : {}),
      });

      const timer = setTimeout(() => {
        try {
          if (child.exitCode === null && child.signalCode === null) treeKill(child);
        } catch {
          // ignore
        }
        finish({
          code: null,
          output: combined.trim(),
          error: `Installation timed out after ${Math.round(timeoutMs / 1000)}s.`,
        });
      }, timeoutMs);

      child.stdout?.setEncoding('utf8');
      child.stdout?.on('data', (chunk: string) => {
        combined += chunk;
      });
      child.stderr?.setEncoding('utf8');
      child.stderr?.on('data', (chunk: string) => {
        combined += chunk;
      });
      child.on('error', (err) => {
        clearTimeout(timer);
        finish({ code: null, output: combined.trim(), error: err.message });
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        finish({ code, output: combined.trim() });
      });
    },
  );

  const refreshed = discoverAcpAgents(opts).find((item) => item.id === id);
  const ok = runResult.code === 0;
  return {
    ok,
    id,
    command: spec.hint,
    output: runResult.output,
    ...(ok
      ? {}
      : {
          error: runResult.error ?? `Install command exited with code ${runResult.code ?? 'null'}.`,
        }),
    ...(refreshed ? { entry: refreshed } : {}),
  };
}
