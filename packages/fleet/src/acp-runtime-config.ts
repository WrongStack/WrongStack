import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  ACPSession,
  type AcpLiveCatalog,
  applyAcpRuntimeValues,
  canonicalAcpAgentId,
  findAgentDescriptor,
  readCachedAcpRegistry,
  readOnlyPermissionPolicy,
  resolveAcpAgentCommand,
  resolveAcpClientProfile,
} from '@wrongstack/acp';
import type { Config } from '@wrongstack/contracts/types';
import type {
  AcpNativeModeSelector,
  AcpRuntimeOptionsResult,
  AcpRuntimeValues,
} from '@wrongstack/contracts/types/acp-runtime';
import { acpRuntimeValuesError } from '@wrongstack/contracts/types/acp-runtime';
import { toErrorMessage, wstackGlobalRoot } from '@wrongstack/core/utils';
import { installedAcpAgents } from './acp-wrongstack-bridge.js';

const pending = new Map<string, Promise<AcpRuntimeOptionsResult>>();
const FRESH_TTL_MS = 10 * 60_000;
const STALE_TTL_MS = 24 * 60 * 60_000;
const NEGATIVE_TTL_MS = 2 * 60_000;
const RESULT_CACHE_MAX = 64;

interface CachedRuntimeEntry {
  value: AcpRuntimeOptionsResult;
  cachedAt: number;
}

const resultCache = new Map<string, CachedRuntimeEntry>();
const negativeCache = new Map<string, { message: string; expiresAt: number }>();
let diskLoaded = false;
let active = 0;
const activeWarmups = new Set<string>();

function diskCachePath(): string {
  return join(wstackGlobalRoot(), 'cache', 'acp-runtime-options.json');
}

function loadDiskCacheOnce(): void {
  if (diskLoaded || process.env['VITEST']) return;
  diskLoaded = true;
  try {
    const raw = readFileSync(diskCachePath(), 'utf8');
    const parsed = JSON.parse(raw) as Record<string, CachedRuntimeEntry>;
    if (!parsed || typeof parsed !== 'object') return;
    const now = Date.now();
    for (const [key, entry] of Object.entries(parsed)) {
      if (
        entry &&
        typeof entry.cachedAt === 'number' &&
        now - entry.cachedAt <= STALE_TTL_MS &&
        entry.value &&
        typeof entry.value.agentId === 'string' &&
        Array.isArray(entry.value.options)
      ) {
        resultCache.set(key, entry);
      }
    }
  } catch {
    // Missing or unreadable cache file is harmless.
  }
}

function persistDiskCache(): void {
  if (process.env['VITEST']) return;
  try {
    const path = diskCachePath();
    mkdirSync(dirname(path), { recursive: true });
    const obj: Record<string, CachedRuntimeEntry> = {};
    for (const [k, v] of resultCache) obj[k] = v;
    writeFileSync(path, JSON.stringify(obj), 'utf8');
  } catch {
    // Best-effort persistence only.
  }
}

/** Clear the runtime discovery cache (used by tests and explicit invalidation). */
export function clearAcpRuntimeInspectCache(): void {
  resultCache.clear();
  negativeCache.clear();
  diskLoaded = false;
}

/**
 * Synchronously read a cached ACP runtime snapshot (models, effort options, modes,
 * slash commands, capabilities) without spawning any subprocess. Returns `undefined`
 * on cache miss.
 */
export function peekCachedAcpRuntime(
  config: Config,
  projectRoot: string,
  agentId: string,
  live: AcpLiveCatalog = readCachedAcpRegistry()?.byId ?? {},
  { enableCacheInTests = false }: { enableCacheInTests?: boolean } = {},
): AcpRuntimeOptionsResult | undefined {
  if (process.env['VITEST'] && !enableCacheInTests) return undefined;
  const cmd = resolveAcpAgentCommand(agentId, config.acp?.agents, live);
  if (!cmd) return undefined;
  const desiredValues = { ...(config.modelRuntime?.acp?.[agentId] ?? {}) };
  for (const skipUnavailable of [true, false]) {
    const key = createHash('sha256')
      .update(JSON.stringify([agentId, projectRoot, cmd, desiredValues, skipUnavailable]))
      .digest('hex');
    const cached = readCachedResult(key, true);
    if (cached) return cached.value;
  }
  return undefined;
}

/**
 * Convert a cached `inspectAcpRuntime` snapshot's `modes` + `currentModeId` into
 * `AcpNativeModeSelector[]` so read-only mode inspection in WebUI/Desktop answers
 * instantaneously without spawning a full leader subprocess before Turn 1.
 */
export function cachedAcpModeSelectors(
  agentId: string,
  cached: AcpRuntimeOptionsResult | undefined,
): AcpNativeModeSelector[] | undefined {
  if (!cached) return undefined;
  const supported = resolveAcpClientProfile(agentId).leaderModes;
  if (cached.modeOptions && cached.modeOptions.length > 0) {
    return cached.modeOptions.map((option) => {
      const allowed =
        supported !== undefined
          ? Object.hasOwn(supported, option.id)
            ? supported[option.id]
            : undefined
          : null;
      return {
        ...option,
        selectableValues:
          allowed === null
            ? option.options.map((choice) => choice.value)
            : option.options
                .map((choice) => choice.value)
                .filter((value) => allowed?.includes(value)),
      };
    });
  }
  if (!cached.modes || cached.modes.length === 0) return undefined;
  const optionId =
    supported && !Object.hasOwn(supported, 'mode') ? (Object.keys(supported)[0] ?? 'mode') : 'mode';
  const allowed =
    supported !== undefined
      ? Object.hasOwn(supported, optionId)
        ? supported[optionId]
        : undefined
      : null;
  const options = cached.modes.map((m) => ({ value: m.id, name: m.name }));
  const currentValue = cached.currentModeId ?? options[0]?.value ?? '';
  if (!currentValue) return undefined;
  return [
    {
      id: optionId,
      name: 'Session mode',
      category: 'mode',
      currentValue,
      options,
      selectableValues:
        allowed === null
          ? options.map((o) => o.value)
          : options.map((o) => o.value).filter((v) => allowed?.includes(v)),
    },
  ];
}

function readCachedResult(
  key: string,
  allowCache: boolean,
): { value: AcpRuntimeOptionsResult; stale: boolean } | undefined {
  if (!allowCache) return undefined;
  loadDiskCacheOnce();
  const entry = resultCache.get(key);
  if (!entry) return undefined;
  const age = Date.now() - entry.cachedAt;
  if (age > STALE_TTL_MS) {
    resultCache.delete(key);
    return undefined;
  }
  return { value: structuredClone(entry.value), stale: age > FRESH_TTL_MS };
}

function writeCachedResult(key: string, value: AcpRuntimeOptionsResult): void {
  if (resultCache.size >= RESULT_CACHE_MAX) {
    const oldest = resultCache.keys().next().value;
    if (oldest !== undefined) resultCache.delete(oldest);
  }
  resultCache.set(key, {
    value: structuredClone(value),
    cachedAt: Date.now(),
  });
  persistDiskCache();
}

/** No prompt, MCP injection or file writes: just an authenticated private session and its selectors. */
export function inspectAcpRuntime(
  config: Config,
  projectRoot: string,
  agentId: string,
  values: AcpRuntimeValues = {},
  live: AcpLiveCatalog = readCachedAcpRegistry()?.byId ?? {},
  options: InspectOptions = {},
): Promise<AcpRuntimeOptionsResult> {
  const invalid = acpRuntimeValuesError(values);
  if (invalid) return Promise.reject(new Error(invalid));
  if (
    config.disabledProviders?.includes('acp') ||
    !installedAcpAgents(config.acp, undefined, live).includes(canonicalAcpAgentId(agentId))
  )
    return Promise.reject(new Error('ACP agent is not enabled in the installed agent list'));
  return inspectInstalledRuntime(config, projectRoot, agentId, values, live, options);
}

interface InspectOptions {
  skipUnavailable?: boolean;
  bypassCache?: boolean;
  timeoutMs?: number;
  enableCacheInTests?: boolean;
}

// Only called with an already verified inventory entry. Warmup checks the catalog
// once, not again for each worker, cache hit and stale-while-revalidate refresh.
function inspectInstalledRuntime(
  config: Config,
  projectRoot: string,
  agentId: string,
  values: AcpRuntimeValues,
  live: AcpLiveCatalog,
  {
    skipUnavailable = false,
    bypassCache = false,
    timeoutMs = 45_000,
    enableCacheInTests = false,
  }: InspectOptions,
): Promise<AcpRuntimeOptionsResult> {
  const cmd = resolveAcpAgentCommand(agentId, config.acp?.agents, live);
  if (!cmd) return Promise.reject(new Error(`Unknown ACP agent: ${agentId}`));
  const desiredValues =
    Object.keys(values).length > 0
      ? { ...values }
      : { ...(config.modelRuntime?.acp?.[agentId] ?? {}) };
  const key = createHash('sha256')
    .update(JSON.stringify([agentId, projectRoot, cmd, desiredValues, skipUnavailable]))
    .digest('hex');
  const useCache = !bypassCache && (!process.env['VITEST'] || enableCacheInTests);
  if (bypassCache) negativeCache.delete(key);
  const cached = readCachedResult(key, useCache);
  if (cached) {
    // Stale-while-revalidate: return cached options immediately and refresh quietly in background.
    if (cached.stale && !pending.has(key) && active < 3) {
      void inspectInstalledRuntime(config, projectRoot, agentId, values, live, {
        skipUnavailable,
        bypassCache: true,
        timeoutMs: 25_000,
        enableCacheInTests,
      }).catch(() => undefined);
    }
    return Promise.resolve(cached.value);
  }
  if (useCache) {
    const neg = negativeCache.get(key);
    if (neg) {
      if (Date.now() <= neg.expiresAt) return Promise.reject(new Error(neg.message));
      negativeCache.delete(key);
    }
  }
  const existing = pending.get(key);
  if (existing) return existing;
  if (active >= 4)
    return Promise.reject(new Error('Agent settings discovery is busy. Retry shortly.'));
  active++;
  const request = (async () => {
    let session: ACPSession | undefined;
    const deadline = setTimeout(
      () => {
        void session?.close({ graceMs: 0 });
      },
      Math.min(90_000, timeoutMs * 2),
    );
    try {
      session = await ACPSession.start({
        ...cmd,
        role: agentId,
        cwd: projectRoot,
        projectRoot,
        timeoutMs,
        permissionPolicy: readOnlyPermissionPolicy,
      });
      await session.openSession();
      const unavailableValues: AcpRuntimeValues = {};
      const options = await applyAcpRuntimeValues(
        session,
        desiredValues,
        undefined,
        skipUnavailable
          ? (id, value) => {
              unavailableValues[id] = value;
            }
          : undefined,
      );
      const applied = Object.fromEntries(
        Object.entries(values).filter(([id]) => !Object.hasOwn(unavailableValues, id)),
      );
      const caps = session.getCapabilities();
      const commands = session
        .getAvailableCommands()
        .slice(0, 64)
        .map((c) => ({
          name: c.name.slice(0, 100),
          ...(c.description ? { description: c.description.slice(0, 300) } : {}),
          ...(c.input?.hint ? { inputHint: c.input.hint.slice(0, 300) } : {}),
        }));
      const modes = session
        .getAvailableModes()
        .slice(0, 32)
        .map((m) => ({
          id: m.id.slice(0, 100),
          name: m.name.slice(0, 200),
          ...(m.description ? { description: m.description.slice(0, 300) } : {}),
        }));
      const modeOptions = session.getSessionModeOptions().slice(0, 16);
      const currentModeId = session.getCurrentModeId();
      const capabilities = {
        ...(caps.promptCapabilities?.image ? { image: true } : {}),
        ...(caps.promptCapabilities?.audio ? { audio: true } : {}),
        ...(caps.promptCapabilities?.embeddedContext ? { embeddedContext: true } : {}),
        ...(caps.loadSession ? { loadSession: true } : {}),
        ...(caps.sessionCapabilities?.resume ? { resume: true } : {}),
        ...(caps.sessionCapabilities?.fork ? { fork: true } : {}),
        ...(caps.sessionCapabilities?.list ? { list: true } : {}),
        ...(caps.sessionCapabilities?.additionalDirectories ? { additionalDirectories: true } : {}),
        ...(session.canSteer() ? { steering: true } : {}),
      };
      const result: AcpRuntimeOptionsResult = {
        agentId,
        options,
        applied,
        ...(Object.keys(unavailableValues).length ? { unavailableValues } : {}),
        ...(commands.length > 0 ? { commands } : {}),
        ...(modes.length > 0 ? { modes } : {}),
        ...(modeOptions.length > 0 ? { modeOptions } : {}),
        ...(currentModeId ? { currentModeId } : {}),
        ...(Object.keys(capabilities).length > 0 ? { capabilities } : {}),
      };
      negativeCache.delete(key);
      if (!process.env['VITEST'] || enableCacheInTests) writeCachedResult(key, result);
      return result;
    } catch (error) {
      if (!process.env['VITEST'] || enableCacheInTests) {
        const message = toErrorMessage(error);
        negativeCache.set(key, { message, expiresAt: Date.now() + NEGATIVE_TTL_MS });
      }
      throw error;
    } finally {
      clearTimeout(deadline);
      try {
        await session?.close({ graceMs: 1000 });
      } finally {
        active--;
        pending.delete(key);
      }
    }
  })();
  pending.set(key, request);
  return request;
}

/**
 * Quietly warm the runtime options cache (models, effort levels, modes, capabilities)
 * for all installed ACP agents in the background so switching to any ACP client
 * in WebUI or Desktop is instant — even before the user selects it.
 *
 * Warms fast native binaries first, then installed adapter-backed CLIs (e.g.
 * `claude-code`, `codex-cli` whose underlying CLI probe already passed) with
 * bounded concurrency (2) so startup stays light while eliminating 15-25s cold
 * stalls on first selection.
 */
export async function warmInstalledAcpRuntimes(
  config: Config,
  projectRoot: string,
  live: AcpLiveCatalog = readCachedAcpRegistry()?.byId ?? {},
): Promise<void> {
  if (config.disabledProviders?.includes('acp')) return;
  if (activeWarmups.has(projectRoot)) return;
  activeWarmups.add(projectRoot);
  try {
    const ids = installedAcpAgents(config.acp, undefined, live);
    const nativeIds: string[] = [];
    const adapterIds: string[] = [];
    for (const agentId of ids) {
      const cmd = resolveAcpAgentCommand(agentId, config.acp?.agents, live);
      if (!cmd) continue;
      if (cmd.command === 'npx' || cmd.command === 'uvx') {
        // Only warm `npx`/`uvx` adapters whose dedicated CLI binary was verified on PATH
        // (e.g. `claude-code` → `claude`, `codex-cli` → `codex`) or explicitly configured
        // by the user. Never download arbitrary live-registry `npx` packages on boot.
        const descriptor = findAgentDescriptor(agentId);
        const hasDedicatedProbe =
          Boolean(descriptor?.probe.command) &&
          descriptor?.probe.command !== 'npx' &&
          descriptor?.probe.command !== 'uvx';
        const explicitlyConfigured = Boolean(config.acp?.agents?.[agentId]);
        if (hasDedicatedProbe || explicitlyConfigured) adapterIds.push(agentId);
      } else {
        nativeIds.push(agentId);
      }
    }
    const ordered = [...nativeIds, ...adapterIds];
    let cursor = 0;
    const worker = async () => {
      while (cursor < ordered.length) {
        const agentId = ordered[cursor++];
        if (!agentId) continue;
        try {
          await inspectInstalledRuntime(config, projectRoot, agentId, {}, live, {
            skipUnavailable: true,
            timeoutMs: 45_000,
          });
        } catch {
          // Best-effort background warmup: ignore unavailable or unauthenticated agents.
        }
      }
    };
    await Promise.all([worker(), worker()]);
  } finally {
    activeWarmups.delete(projectRoot);
  }
}
