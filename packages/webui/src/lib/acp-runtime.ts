import type {
  AcpNativeModeChoice,
  AcpNativeModeSelector,
  AcpRuntimeOptionsResult,
  AcpRuntimeValues,
} from '@wrongstack/contracts/types/acp-runtime';
import { acpModeKey, useAcpModeStore } from '@/stores/acp-mode-store';
import { safeId } from './utils';
import { getWSClient } from './ws-client';

const CLIENT_CACHE_TTL_MS = 60_000;
const MAX_PREFETCH_AGENTS = 12;
const clientRuntimeCache = new Map<string, { value: AcpRuntimeOptionsResult; expiresAt: number }>();
const inFlightRuntime = new Map<string, Promise<AcpRuntimeOptionsResult>>();

function runtimeCacheKey(
  agentId: string,
  values: AcpRuntimeValues,
  skipUnavailable: boolean,
): string {
  const sorted = Object.keys(values)
    .sort()
    .map((k) => [k, values[k]]);
  return `${agentId}:${skipUnavailable ? '1' : '0'}:${JSON.stringify(sorted)}`;
}

/**
 * Synchronously format a compact one-line summary (`model · effort · mode`)
 * from the browser's already-warmed ACP runtime cache without triggering any
 * network or subprocess call. Returns `undefined` on cache miss.
 */
export function peekClientAcpRuntimeSummary(agentId: string): string | undefined {
  const bare = agentId.startsWith('acp/') ? agentId.slice(4) : agentId;
  if (!bare) return undefined;
  const now = Date.now();
  let match: AcpRuntimeOptionsResult | undefined;
  for (const skip of [true, false]) {
    const entry = clientRuntimeCache.get(runtimeCacheKey(bare, {}, skip));
    if (entry && now <= entry.expiresAt) {
      match = entry.value;
      break;
    }
  }
  if (!match) return undefined;
  const parts: string[] = [];
  const labelFor = (opt: AcpRuntimeOptionsResult['options'][number]) =>
    opt.options.find((o) => o.value === opt.currentValue)?.name ?? opt.currentValue;
  const modelOpt = match.options.find((o) => o.category === 'model' || o.id === 'model');
  if (modelOpt?.currentValue) parts.push(labelFor(modelOpt));
  const effortOpt = match.options.find(
    (o) =>
      o.category === 'thought_level' ||
      o.id === 'thought_level' ||
      o.id === 'reasoning_effort' ||
      o.id === 'effort',
  );
  if (effortOpt?.currentValue) parts.push(labelFor(effortOpt));
  if (match.currentModeId) {
    const modeLabel =
      match.modes?.find((m) => m.id === match.currentModeId)?.name ?? match.currentModeId;
    if (modeLabel && modeLabel.toLowerCase() !== 'default') parts.push(modeLabel);
  }
  return parts.length > 0 ? parts.join(' · ') : undefined;
}

export function clearClientAcpRuntimeCache(agentId?: string): void {
  if (!agentId) {
    clientRuntimeCache.clear();
    inFlightRuntime.clear();
    return;
  }
  const prefix = `${agentId}:`;
  for (const key of clientRuntimeCache.keys()) {
    if (key.startsWith(prefix)) clientRuntimeCache.delete(key);
  }
  for (const key of inFlightRuntime.keys()) {
    if (key.startsWith(prefix)) inFlightRuntime.delete(key);
  }
}

/**
 * Quietly pre-warm browser-side ACP runtime options (model list, effort levels,
 * modes) from the server's already-warmed cache so switching to an ACP client in
 * the composer is instantaneous with zero loading flash.
 */
export function prefetchAcpRuntimes(agentIds: readonly string[]): void {
  const client = getWSClient();
  if (client.status.state !== 'open') return;
  const unique = [...new Set(agentIds.map((id) => (id.startsWith('acp/') ? id.slice(4) : id)))]
    .filter((id) => id.length > 0)
    .slice(0, MAX_PREFETCH_AGENTS);
  for (const agentId of unique) {
    const key = runtimeCacheKey(agentId, {}, true);
    const cached = clientRuntimeCache.get(key);
    if ((cached && Date.now() <= cached.expiresAt) || inFlightRuntime.has(key)) continue;
    void requestAcpRuntime(agentId, {}, true, false, true).catch(() => undefined);
  }
}

export function saveSessionAcpRuntime(
  settings: import('@wrongstack/contracts/types/acp-runtime').AcpRuntimeSelections,
  sessionId: string | null,
): Promise<void> {
  for (const agentId of Object.keys(settings)) clearClientAcpRuntimeCache(agentId);
  const client = getWSClient();
  if (!sessionId || client.status.state !== 'open')
    return Promise.reject(new Error('ACP settings require a connected session.'));
  const requestId = safeId();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      off();
      reject(new Error('ACP settings save was not confirmed.'));
    }, 15_000);
    const off = client.on('key.operation_result', (message) => {
      const payload = message.payload as Record<string, unknown>;
      if (payload['requestId'] !== requestId) return;
      clearTimeout(timer);
      off();
      if (payload['success'] !== true)
        reject(new Error(String(payload['message'] ?? 'ACP settings save failed.')));
      else resolve();
    });
    if (
      !client.send({
        type: 'prefs.update',
        payload: { sessionId, requestId, acpRuntime: settings },
      })
    ) {
      clearTimeout(timer);
      off();
      reject(new Error('ACP settings save could not be sent.'));
    }
  });
}

export function requestAcpRuntime(
  agentId: string,
  values: AcpRuntimeValues,
  skipUnavailable = false,
  bypassCache = false,
  cacheOnly = false,
): Promise<AcpRuntimeOptionsResult> {
  const cacheKey = runtimeCacheKey(agentId, values, skipUnavailable);
  if (!bypassCache) {
    const cached = clientRuntimeCache.get(cacheKey);
    if (cached && Date.now() <= cached.expiresAt) {
      return Promise.resolve(cached.value);
    }
    if (cached) clientRuntimeCache.delete(cacheKey);
    if (!cacheOnly) {
      const existing = inFlightRuntime.get(cacheKey);
      if (existing) return existing;
    }
  }
  const client = getWSClient();
  if (client.status.state !== 'open')
    return Promise.reject(new Error('ACP settings require a connected session.'));
  const requestId = safeId();
  const pending = new Promise<AcpRuntimeOptionsResult>((resolve, reject) => {
    const timer = setTimeout(() => {
      off();
      reject(new Error('ACP settings request timed out.'));
    }, 100_000);
    const off = client.on('acp.config_options', (message) => {
      const payload = message.payload as Record<string, unknown>;
      if (payload['requestId'] !== requestId) return;
      clearTimeout(timer);
      off();
      if (payload['ok'] !== true)
        reject(new Error(String(payload['error'] ?? 'ACP settings request failed.')));
      else {
        const result = payload as unknown as AcpRuntimeOptionsResult;
        clientRuntimeCache.set(cacheKey, {
          value: result,
          expiresAt: Date.now() + CLIENT_CACHE_TTL_MS,
        });
        resolve(result);
      }
    });
    if (
      !client.send({
        type: 'acp.config_options',
        payload: {
          agentId,
          values,
          requestId,
          ...(skipUnavailable ? { skipUnavailable } : {}),
          ...(bypassCache ? { bypassCache } : {}),
          ...(cacheOnly ? { cacheOnly } : {}),
        },
      })
    ) {
      clearTimeout(timer);
      off();
      reject(new Error('ACP settings require a connected session.'));
    }
  });
  if (!bypassCache && !cacheOnly) {
    inFlightRuntime.set(cacheKey, pending);
    // `finally` would return a derived promise that re-rejects unobserved; the
    // caller observes `pending` itself, so settle-only cleanup handles both arms.
    const release = () => {
      if (inFlightRuntime.get(cacheKey) === pending) inFlightRuntime.delete(cacheKey);
    };
    pending.then(release, release);
  }
  return pending;
}

export function requestAcpMode(
  agentId: string,
  sessionId: string | null,
  choice?: AcpNativeModeChoice,
): Promise<{ modes: AcpNativeModeSelector[] }> {
  const client = getWSClient();
  if (client.status.state !== 'open')
    return Promise.reject(new Error('ACP mode requires a connected session.'));
  const requestId = safeId();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      off();
      reject(new Error('ACP mode request timed out.'));
    }, 100_000);
    const off = client.on('acp.mode', (message) => {
      const payload = message.payload as Record<string, unknown>;
      if (payload['requestId'] !== requestId) return;
      clearTimeout(timer);
      off();
      if (payload['ok'] !== true)
        reject(new Error(String(payload['error'] ?? 'ACP mode request failed.')));
      else {
        const modes = (payload['modes'] as AcpNativeModeSelector[] | undefined) ?? [];
        useAcpModeStore.getState().record(acpModeKey(sessionId, agentId), modes);
        resolve({ modes });
      }
    });
    if (
      !client.send({
        type: 'acp.mode',
        payload: {
          agentId,
          ...(sessionId ? { sessionId } : {}),
          ...(choice?.optionId ? { optionId: choice.optionId } : {}),
          ...(choice?.value ? { value: choice.value } : {}),
          requestId,
        },
      })
    ) {
      clearTimeout(timer);
      off();
      reject(new Error('ACP mode requires a connected session.'));
    }
  });
}
