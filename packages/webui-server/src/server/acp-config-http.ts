/**
 * Loopback HTTP read/write helpers for the active profile's `config.acp`
 * section (custom agent overrides, MCP bridge servers/surface, leader sideModel).
 *
 * Security:
 *   - Only ever reads/returns the `acp` section — never exposes provider API keys
 *     or unrelated profile settings.
 *   - Validates every field (no control chars / NUL bytes / invalid server names).
 */

import { mkdir, readFile } from 'node:fs/promises';
import * as path from 'node:path';
import type { Config } from '@wrongstack/contracts/types';
import { atomicWrite, wstackGlobalRoot } from '@wrongstack/core/utils';

type AcpConfig = NonNullable<Config['acp']>;
type BridgeServer = NonNullable<NonNullable<AcpConfig['bridge']>['servers']>[number];

const ALLOWED_BRIDGE_SERVERS = new Set<BridgeServer>([
  'codebase-index',
  'sage',
  'mailbox',
  'kanban',
  'requirement-intake',
]);

async function activeProfileConfigPath(): Promise<{ profile: string; filePath: string }> {
  const root = wstackGlobalRoot();
  let profile = 'default';
  try {
    const raw = await readFile(path.join(root, 'config.json'), 'utf8');
    const parsed = JSON.parse(raw) as { activeProfile?: unknown };
    if (typeof parsed?.activeProfile === 'string' && parsed.activeProfile.trim()) {
      profile = parsed.activeProfile.trim();
    }
  } catch {
    // default profile
  }
  return { profile, filePath: path.join(root, 'profiles', profile, 'config.json') };
}

async function readProfileJson(filePath: string): Promise<Record<string, unknown>> {
  try {
    const raw = await readFile(filePath, 'utf8');
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

export async function readActiveAcpConfig(): Promise<{ profile: string; acp: AcpConfig }> {
  const { profile, filePath } = await activeProfileConfigPath();
  const root = await readProfileJson(filePath);
  const acp =
    root['acp'] && typeof root['acp'] === 'object' && !Array.isArray(root['acp'])
      ? (root['acp'] as AcpConfig)
      : {};
  return { profile, acp };
}

function isSafeString(value: unknown): value is string {
  return typeof value === 'string' && !value.includes('\0') && !/[\u0000-\u001f\u007f]/.test(value);
}

function sanitizeAcpConfig(
  input: unknown,
): { ok: true; acp: AcpConfig } | { ok: false; error: string } {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, error: 'Expected an object for acp config.' };
  }
  const obj = input as Record<string, unknown>;
  const out: AcpConfig = {};

  if (obj['agents'] !== undefined) {
    if (!obj['agents'] || typeof obj['agents'] !== 'object' || Array.isArray(obj['agents'])) {
      return { ok: false, error: 'acp.agents must be an object.' };
    }
    const agents: NonNullable<AcpConfig['agents']> = {};
    for (const [rawId, rawSpec] of Object.entries(obj['agents'] as Record<string, unknown>)) {
      const id = rawId.trim().toLowerCase();
      if (
        !id ||
        !isSafeString(id) ||
        id === '__proto__' ||
        id === 'constructor' ||
        id === 'prototype'
      ) {
        return { ok: false, error: `Invalid agent id "${rawId}".` };
      }
      if (!rawSpec || typeof rawSpec !== 'object' || Array.isArray(rawSpec)) {
        return { ok: false, error: `Invalid config for agent "${id}".` };
      }
      const spec = rawSpec as Record<string, unknown>;
      const command = typeof spec['command'] === 'string' ? spec['command'].trim() : '';
      if (!command || !isSafeString(command)) {
        return { ok: false, error: `Agent "${id}" requires a valid command.` };
      }
      let args: string[] | undefined;
      if (spec['args'] !== undefined) {
        if (!Array.isArray(spec['args']) || !spec['args'].every((item) => isSafeString(item))) {
          return { ok: false, error: `Agent "${id}" args must be an array of strings.` };
        }
        args = (spec['args'] as string[]).map((item) => item.trim()).filter(Boolean);
      }
      agents[id] = { command, ...(args && args.length > 0 ? { args } : {}) };
    }
    if (Object.keys(agents).length > 0) out.agents = agents;
  }

  if (obj['bridge'] !== undefined) {
    if (!obj['bridge'] || typeof obj['bridge'] !== 'object' || Array.isArray(obj['bridge'])) {
      return { ok: false, error: 'acp.bridge must be an object.' };
    }
    const b = obj['bridge'] as Record<string, unknown>;
    const bridge: NonNullable<AcpConfig['bridge']> = {};
    if (b['servers'] !== undefined) {
      if (!Array.isArray(b['servers'])) {
        return { ok: false, error: 'acp.bridge.servers must be an array.' };
      }
      const servers: BridgeServer[] = [];
      for (const s of b['servers']) {
        if (typeof s !== 'string' || !ALLOWED_BRIDGE_SERVERS.has(s as BridgeServer)) {
          return { ok: false, error: `Unsupported bridge server "${String(s)}".` };
        }
        if (!servers.includes(s as BridgeServer)) servers.push(s as BridgeServer);
      }
      bridge.servers = servers;
    }
    if (b['indexSurface'] !== undefined) {
      if (b['indexSurface'] !== 'mcp' && b['indexSurface'] !== 'cli') {
        return { ok: false, error: 'acp.bridge.indexSurface must be "mcp" or "cli".' };
      }
      bridge.indexSurface = b['indexSurface'];
    }
    if (b['agents'] !== undefined) {
      if (!Array.isArray(b['agents']) || !b['agents'].every((item) => isSafeString(item))) {
        return { ok: false, error: 'acp.bridge.agents must be an array of strings.' };
      }
      bridge.agents = (b['agents'] as string[]).map((item) => item.trim()).filter(Boolean);
    }
    if (Object.keys(bridge).length > 0) out.bridge = bridge;
  }

  if (obj['leader'] !== undefined) {
    if (!obj['leader'] || typeof obj['leader'] !== 'object' || Array.isArray(obj['leader'])) {
      return { ok: false, error: 'acp.leader must be an object.' };
    }
    const l = obj['leader'] as Record<string, unknown>;
    if (l['sideModel'] !== undefined) {
      if (!isSafeString(l['sideModel'])) {
        return { ok: false, error: 'acp.leader.sideModel must be a string.' };
      }
      const sideModel = l['sideModel'].trim();
      if (sideModel) out.leader = { sideModel };
    }
  }

  return { ok: true, acp: out };
}

export async function saveActiveAcpConfig(
  input: unknown,
): Promise<{ ok: true; profile: string; acp: AcpConfig } | { ok: false; error: string }> {
  const sanitized = sanitizeAcpConfig(input);
  if (!sanitized.ok) return sanitized;
  const { profile, filePath } = await activeProfileConfigPath();
  const root = await readProfileJson(filePath);
  if (Object.keys(sanitized.acp).length > 0) {
    root['acp'] = sanitized.acp;
  } else {
    delete root['acp'];
  }
  await mkdir(path.dirname(filePath), { recursive: true });
  await atomicWrite(filePath, `${JSON.stringify(root, null, 2)}\n`);
  return { ok: true, profile, acp: sanitized.acp };
}
