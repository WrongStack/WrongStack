/**
 * HQ server — general utility functions.
 *
 * @module hq-server/utils
 */

import * as fs from 'node:fs/promises';
import type * as http from 'node:http';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  isSafePathSegment as coreIsSafePathSegment,
  isSafeSessionId as coreIsSafeSessionId,
} from '@wrongstack/core/utils';
import type { HqEventEnvelope, HqPersistence, HqTranscriptEntry } from '@wrongstack/hq';
import { resolveHqDataDir } from '@wrongstack/hq';

// ── Constants ──────────────────────────────────────────────────────────────

export const TRANSCRIPT_RING_MAX = 4000;
export const MAX_TRANSCRIPT_SESSIONS = 400;
export const MAX_AGENT_RINGS = 800;

// ── Map eviction (LRU-by-insertion-order) ──────────────────────────────────

/**
 * Evict oldest entries from a Map until its size ≤ max.
 * Maps are insertion-ordered, so iterating keys() gives the oldest first.
 */
export function evictOldest(map: Map<string, unknown>, max: number): void {
  while (map.size > max) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
}

// ── Transcript helpers ─────────────────────────────────────────────────────

/**
 * Ring key for one subagent's transcript. Scoped by session so same-named
 * agents in different sessions (every leader is id 'leader') stay separate.
 * Falls back to the bare subId when no session id is known (legacy clients).
 */
export function agentRingKey(sessionId: string | undefined, subId: string): string {
  return sessionId ? `${sessionId}::${subId}` : subId;
}

/**
 * Convert an `agent.message` payload record into a `HqTranscriptEntry` that
 * is compact and viewable in the HQ session timeline. Mirrors the mapping the
 * TUI-side buffered-transcript writer applies so the HQ stream looks
 * identically to the live stream (thinking→thinking, system/status→system).
 */
export function agentMessageToEntry(p: Record<string, unknown>): HqTranscriptEntry {
  const kind = typeof p['kind'] === 'string' ? p['kind'] : 'text';
  const role: HqTranscriptEntry['role'] =
    kind === 'thinking'
      ? 'thinking'
      : kind === 'tool_use' || kind === 'tool_result'
        ? 'tool'
        : kind === 'error'
          ? 'error'
          : kind === 'status' || kind === 'system'
            ? 'system'
            : 'assistant';
  return {
    ts: typeof p['ts'] === 'string' ? p['ts'] : new Date().toISOString(),
    role,
    text: typeof p['content'] === 'string' ? p['content'] : '',
    ...(typeof p['toolName'] === 'string' ? { tool: p['toolName'] } : {}),
    ...(kind === 'error' ? { isError: true } : {}),
  };
}

/**
 * Read one local subagent's FULL conversation from disk. The agent monitor
 * writes every timeline entry to
 *   <projectSessions>/<sessionId>/subagents/transcripts/<subId>/transcript.jsonl
 * so for sessions on THIS machine we can serve the complete history — not
 * just the ≤4000-entry live ring. Returns null when the session isn't local
 * or the file is absent (caller falls back to the ring).
 */
export async function readLocalSubagentTranscript(
  sessionId: string,
  subagentId: string,
): Promise<HqTranscriptEntry[] | null> {
  let registryFailed = false;
  try {
    const { getSessionRegistry } = await import('@wrongstack/core/storage');
    const { resolveWstackPaths, sessionScopedPath } = await import('@wrongstack/core/utils');
    const globalRoot = path.dirname(resolveHqDataDir());
    const registry = getSessionRegistry(globalRoot);
    const entry = await registry.get(sessionId).catch((err: unknown) => {
      registryFailed = true;
      throw err;
    });
    if (!entry) return null; // remote session — no local disk to read
    const paths = resolveWstackPaths({ projectRoot: entry.projectRoot, globalRoot });
    const sessionDir = sessionScopedPath(paths.projectSessions, sessionId, '');
    // WS-019: `subagentId` reaches here from a URL path segment.
    // `decodePathSegment` already refuses anything that is not a plain
    // component, so this is the second lock rather than the first — but a
    // read guarded only at its caller is one refactor away from being
    // unguarded, and this function is exported.
    if (!isSafePathSegment(subagentId)) return null;
    const transcriptsRoot = path.resolve(sessionDir, 'subagents', 'transcripts');
    const file = path.resolve(transcriptsRoot, subagentId, 'transcript.jsonl');
    // Containment, verified on the resolved path rather than inferred from the
    // input: whatever the segment rule missed, the read still cannot leave the
    // session's own transcript directory.
    if (!file.startsWith(transcriptsRoot + path.sep)) return null;
    const raw = await fs.readFile(file, 'utf8').catch(() => null);
    if (raw === null) return null;
    const out: HqTranscriptEntry[] = [];
    for (const line of raw.split('\n')) {
      const trimmed = line.trim();
      if (trimmed.length === 0) continue;
      try {
        out.push(agentMessageToEntry(JSON.parse(trimmed) as Record<string, unknown>));
      } catch {
        // Skip a torn/partial trailing line — best-effort replay.
      }
    }
    return out;
  } catch (err) {
    // A failed registry read is not "this session is remote / has no local
    // file" — that null would silently downgrade the transcript to the ring.
    if (registryFailed) throw err;
    return null;
  }
}

// ── String/path utilities ──────────────────────────────────────────────────

/**
 * Percent-decode ONE URL path segment and reject anything that is not a safe
 * single path component.
 *
 * WS-019: this used to be `decodeURIComponent` and nothing else, and its
 * output is joined straight onto a filesystem path in
 * {@link readLocalSubagentTranscript}. `%2e%2e%2f` decodes to `../`, so a
 * request could walk out of the session's transcript directory and read any
 * `transcript.jsonl` on the machine — other projects' sessions included.
 * Percent-decoding is the step that CREATES the traversal, so validating
 * before decoding would have checked the wrong string.
 *
 * The rule is a whole path component or nothing: no separators, no `.`/`..`,
 * no NUL, no drive-letter colon, non-empty, and length-bounded. Real ids are
 * generated tokens, so nothing legitimate is excluded.
 */
export function decodePathSegment(value: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(value);
  } catch {
    return null;
  }
  return isSafePathSegment(decoded) ? decoded : null;
}

/**
 * Percent-decode a session id that may contain a date-shard separator.
 *
 * Session ids are `YYYY-MM-DD/sess_<ULID>` (see `generateSessionId`), so a
 * literal `/` is legitimate. This decoder allows that one shape while still
 * blocking traversal (`..`, backslash, NUL, drive-relative forms). The
 * resolved-path containment check in {@link readLocalSubagentTranscript}
 * is the second lock.
 */
export function decodeSessionId(value: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(value);
  } catch {
    return null;
  }
  return isSafeSessionId(decoded) ? decoded : null;
}

/**
 * True when `value` is usable as exactly one filesystem path component.
 *
 * Delegates to the canonical rule in `@wrongstack/core/utils`. The local copy
 * had drifted by omitting the Windows reserved-name check, so HQ route ids
 * like `CON` were accepted even though they cannot name a file. The export
 * stays for its existing callers.
 */
export function isSafePathSegment(value: string): boolean {
  return coreIsSafePathSegment(value);
}

/**
 * Session IDs are `YYYY-MM-DD/sess_<ULID>` — one forward slash is the
 * date-shard separator. Legacy flat ids (no slash) remain readable too
 * (`generateSessionId` in core/storage/session-id.ts), so accept one OR two
 * components while blocking everything that {@link isSafePathSegment} blocks:
 * no backslash, NUL, or drive-relative colon; no `.`/`..`; no empty component;
 * no deeper nesting (three or more components). The resolved-path containment
 * check in `sessionScopedPath` (core/utils) is the second lock.
 */
export function isSafeSessionId(value: string): boolean {
  // Delegates: the rule now has one definition in
  // `@wrongstack/core/utils/path-segment`, because it had already split in
  // two — this copy validated while `webui-server`'s same-named
  // `decodeSessionId` did not. The export stays for its existing callers.
  return coreIsSafeSessionId(value);
}

/** Normalize display host — "0.0.0.0" prints as "127.0.0.1" for user-facing URLs. */
function displayHost(host: string): string {
  return host === '0.0.0.0' ? '127.0.0.1' : host;
}

// ── HTTP body helpers ──────────────────────────────────────────────────────

class RequestBodyTooLargeError extends Error {}

/** Read the full body of an HTTP request as a UTF-8 string (capped at 1 MB). */
export function readRequestBody(req: http.IncomingMessage, maxBytes = 1_000_000): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let settled = false;
    req.on('data', (chunk: Buffer) => {
      if (settled) return;
      size += chunk.length;
      if (size > maxBytes) {
        settled = true;
        chunks.length = 0;
        reject(new RequestBodyTooLargeError('request body too large'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!settled) resolve(Buffer.concat(chunks).toString('utf8'));
    });
    req.on('error', (error) => {
      if (!settled) reject(error);
    });
  });
}

export function writeInvalidBody(res: http.ServerResponse, error: unknown): void {
  const tooLarge = error instanceof RequestBodyTooLargeError;
  res.writeHead(tooLarge ? 413 : 400, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: tooLarge ? 'request body too large' : 'invalid json body' }));
}

// ── URL builders ───────────────────────────────────────────────────────────

export function parseHqRequestUrl(
  rawUrl: string | undefined,
  host: string,
  port: number,
): URL | null {
  try {
    return new URL(rawUrl ?? '/', `http://${displayHost(host)}:${port}`);
  } catch {
    return null;
  }
}

export function buildHttpUrl(host: string, port: number, token?: string, tls = false): string {
  const url = new URL(`${tls ? 'https' : 'http'}://${displayHost(host)}:${port}/`);
  if (token) url.searchParams.set('token', token);
  return url.toString();
}

/**
 * Build the browser startup URL with a one-time bootstrap code in the
 * fragment (`#bootstrap=…`). Fragments never reach HTTP access logs,
 * Referer headers, or proxy caches — unlike query-string tokens. The
 * SPA extracts the fragment, POSTs it to `/api/auth/bootstrap`, and
 * receives only an HttpOnly session cookie.
 */
export function buildBootstrapHttpUrl(
  host: string,
  port: number,
  bootstrapCode: string,
  tls = false,
): string {
  const url = new URL(`${tls ? 'https' : 'http'}://${displayHost(host)}:${port}/`);
  url.hash = `bootstrap=${bootstrapCode}`;
  return url.toString();
}

/** The URL printed at startup: carries a one-time bootstrap code when one was issued. */
export function buildStartupBrowserUrl(
  host: string,
  port: number,
  tls: boolean,
  bootstrapCode: string | undefined,
): string {
  return bootstrapCode !== undefined
    ? buildBootstrapHttpUrl(host, port, bootstrapCode, tls)
    : buildHttpUrl(host, port, undefined, tls);
}

export function buildClientWsUrl(host: string, port: number, token?: string, tls = false): string {
  const url = new URL(`${tls ? 'wss' : 'ws'}://${displayHost(host)}:${port}/ws/client`);
  if (token) url.searchParams.set('token', token);
  return url.toString();
}

/**
 * Validate and normalize a browser-facing HQ origin supplied for a persistent
 * HTTPS reverse proxy. Paths, credentials, query strings and fragments are
 * refused because the value becomes a Host/Origin trust-boundary entry.
 */
export function normalizeHqPublicOrigin(value: string): string {
  const parsed = new URL(value.trim());
  if (
    parsed.protocol !== 'https:' ||
    parsed.username !== '' ||
    parsed.password !== '' ||
    (parsed.pathname !== '' && parsed.pathname !== '/') ||
    parsed.search !== '' ||
    parsed.hash !== ''
  ) {
    throw new TypeError(
      'HQ public URL must be an exact HTTPS origin without a path or credentials.',
    );
  }
  return parsed.origin;
}

// ── Runtime marker ─────────────────────────────────────────────────────────

export function hqRuntimeMarkerPath(dataDir: string): string {
  return path.join(dataDir, 'runtime.json');
}

// ── LAN addresses ──────────────────────────────────────────────────────────

/** Non-internal IPv4 addresses, so we can print URLs reachable from other machines. */
export function lanIPv4Addresses(): string[] {
  const out: string[] = [];
  try {
    const ifaces = os.networkInterfaces();
    for (const name of Object.keys(ifaces)) {
      for (const ni of ifaces[name] ?? []) {
        if (ni.family === 'IPv4' && !ni.internal) out.push(ni.address);
      }
    }
  } catch {
    // best-effort
  }
  return out;
}

// ── String truncation (safe for summaries) ─────────────────────────────────

export function truncateHqSummary(value: unknown, maxLength: number): string | undefined {
  if (typeof value !== 'string' || value.length === 0) return undefined;
  if (!Number.isFinite(maxLength) || maxLength <= 0) return undefined;
  const cap = Math.floor(maxLength);
  if (cap <= 0) return undefined;
  if (value.length <= cap) return value;
  // Reserve the suffix's length INSIDE the cap so the total never exceeds
  // maxLength — the old code appended "…[truncated:N]" on top of the capped
  // prefix, so a summary could come out longer than both the cap and the
  // original input. When the cap cannot even fit the suffix, emit a bare
  // ellipsis rather than overflow.
  const suffix = `…[truncated:${value.length - cap}]`;
  if (cap <= suffix.length) return '…';
  let prefixLen = cap - suffix.length;
  // Never end the prefix on the high half of a surrogate pair: the summary goes out over the
  // HQ websocket as JSON, where a lone `\udXXX` escape is ill-formed.
  const last = value.charCodeAt(prefixLen - 1);
  if (prefixLen > 0 && last >= 0xd800 && last <= 0xdbff) prefixLen -= 1;
  return `${value.slice(0, prefixLen)}${suffix}`;
}

// ── Machine key ────────────────────────────────────────────────────────────

/**
 * Stable per-machine key (hostname-first). Owned by `@wrongstack/hq`, where the
 * machine roster keys by it too, so the two can never group differently.
 */
export { hqMachineKey } from '@wrongstack/hq';

// ── Timeseries signal extraction ───────────────────────────────────────────

/**
 * Fold a cost/tool signal from an event envelope into the timeseries store.
 * Recognizes `session.usage` (cost/tokens, plus model/provider/cache
 * dimensions) and `tool.completed` (tool call). Best-effort, never throws.
 */
export function recordTimeseriesSignal(
  persistence: HqPersistence,
  event: HqEventEnvelope,
  /** The reporting client's machine key (hqMachineKey), for the per-machine breakdown. */
  machineKey?: string,
): void {
  // Every envelope names its project; the machine comes from the connection.
  const where = {
    ...(event.projectId ? { projectId: event.projectId } : {}),
    ...(machineKey ? { machineKey } : {}),
  };
  try {
    if (event.type === 'session.usage') {
      const p = event.payload as {
        costUsd?: number;
        inputTokens?: number;
        outputTokens?: number;
        model?: string;
        provider?: string;
        cacheRead?: number;
        cacheWrite?: number;
      };
      persistence.timeseries.record({
        ts: Date.parse(event.timestamp) || Date.now(),
        ...(typeof p.costUsd === 'number' ? { costUsd: p.costUsd } : {}),
        ...(typeof p.inputTokens === 'number' ? { inputTokens: p.inputTokens } : {}),
        ...(typeof p.outputTokens === 'number' ? { outputTokens: p.outputTokens } : {}),
        ...(typeof p.model === 'string' && p.model.length > 0 ? { model: p.model } : {}),
        ...(typeof p.provider === 'string' && p.provider.length > 0
          ? { provider: p.provider }
          : {}),
        ...(typeof p.cacheRead === 'number' ? { cacheRead: p.cacheRead } : {}),
        ...(typeof p.cacheWrite === 'number' ? { cacheWrite: p.cacheWrite } : {}),
        ...where,
      });
    } else if (event.type === 'tool.completed') {
      persistence.timeseries.record({
        ts: Date.parse(event.timestamp) || Date.now(),
        toolCalls: 1,
        ...where,
      });
    }
  } catch {
    /* best-effort */
  }
}

// ── API error sanitization ─────────────────────────────────────────────────

/**
 * Re-exported from `@wrongstack/core/security`.
 *
 * WS-066: this used to be an HQ-local implementation, which is why the WebUI
 * and VibeUI servers — which have the same JSON-API surface — never adopted
 * it and forwarded `String(err)` verbatim instead. One implementation now
 * serves every server surface.
 */
export { sanitizeApiError } from '@wrongstack/core/security';
