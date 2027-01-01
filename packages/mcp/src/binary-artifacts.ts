/**
 * binary-artifacts — bounded, best-effort retention of MCP binary payloads.
 *
 * An MCP tool result can carry audio or an arbitrary binary resource. Those
 * bytes never go into the model context (or the JSONL session log) as base64,
 * so before this module the payload was discarded and only a "~N KB, not
 * inlined" note remained: neither the model nor the user could open it.
 *
 * The payload is written once to `<wstack global root>/mcp-artifacts/` and the
 * rendered note carries the path so a file tool can reach it on demand.
 *
 * Properties:
 *   - bounded: payloads over MAX_ARTIFACT_BYTES are not written
 *   - validated: only well-formed base64 is decoded
 *   - content-addressed: the file name is the payload hash plus an extension
 *     from a fixed MIME allowlist. A server-supplied name or URI never reaches
 *     the filesystem, so there is no path-traversal surface
 *   - idempotent: the same payload rendered twice writes one file
 *   - best-effort: any fs error returns undefined and the caller keeps the
 *     plain "not inlined" note; a tool call never fails because of it
 *   - retention: files older than 7 days are swept once per process
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, statSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import { wstackGlobalRoot } from '@wrongstack/core/utils';

/** Largest decoded payload that is retained. */
export const MAX_ARTIFACT_BYTES = 20 * 1024 * 1024;
const RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

const EXTENSION_BY_MIME: Readonly<Record<string, string>> = {
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/wave': 'wav',
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/ogg': 'ogg',
  'audio/flac': 'flac',
  'audio/aac': 'aac',
  'audio/webm': 'weba',
  'application/pdf': 'pdf',
  'application/zip': 'zip',
  'application/json': 'json',
  'text/plain': 'txt',
};

let sweepDone = false;

/** Directory that holds retained MCP binary payloads. */
export function mcpArtifactDir(): string {
  return path.join(wstackGlobalRoot(), 'mcp-artifacts');
}

/** Reset the once-per-process sweep memo (test hook). */
export function _resetMcpArtifactSweepForTests(): void {
  sweepDone = false;
}

function sweepOld(dir: string): void {
  if (sweepDone) return;
  sweepDone = true;
  try {
    const now = Date.now();
    for (const name of readdirSync(dir)) {
      const file = path.join(dir, name);
      try {
        if (now - statSync(file).mtimeMs > RETENTION_MS) unlinkSync(file);
      } catch {
        // Raced with another process or a locked file — next sweep retries.
      }
    }
  } catch {
    // Directory unreadable — retention is best-effort.
  }
}

function extensionFor(mimeType: string | undefined): string {
  const mime = (mimeType ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
  return Object.hasOwn(EXTENSION_BY_MIME, mime) ? EXTENSION_BY_MIME[mime]! : 'bin';
}

/**
 * Persist a base64 payload and return the absolute file path, or `undefined`
 * when it is empty, malformed, over the size bound, or cannot be written.
 */
export function saveMcpBinaryPayload(
  base64: string,
  mimeType: string | undefined,
): string | undefined {
  const data = base64.trim();
  if (data.length === 0 || data.length % 4 !== 0 || !BASE64.test(data)) return undefined;
  const padding = data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0;
  // Size is known from the text length, so an oversized payload is rejected
  // before any decode allocates it.
  if ((data.length / 4) * 3 - padding > MAX_ARTIFACT_BYTES) return undefined;
  try {
    const bytes = Buffer.from(data, 'base64');
    const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 24);
    const dir = mcpArtifactDir();
    const file = path.join(dir, `${hash}.${extensionFor(mimeType)}`);
    mkdirSync(dir, { recursive: true });
    // 'wx': an identical payload already on disk is left alone (idempotent).
    try {
      writeFileSync(file, bytes, { flag: 'wx', mode: 0o600 });
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
      // Re-used payload: refresh its age so the sweep below cannot delete the
      // very file this call is about to return.
      const now = new Date();
      utimesSync(file, now, now);
    }
    sweepOld(dir);
    return file;
  } catch {
    return undefined;
  }
}
