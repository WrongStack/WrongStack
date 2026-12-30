import type * as http from 'node:http';
import { sanitizeApiError } from '@wrongstack/core/security';
import type { AnalyzeDepth } from '@wrongstack/techstack';

/** Upper bound on the JSON body for POST endpoints that accept options. */
const ANALYZE_BODY_LIMIT_BYTES = 16 * 1024;

/** Pipeline depth values accepted on the wire. */
const DEPTH_VALUES: readonly AnalyzeDepth[] = ['inventory', 'enrich', 'full'];

/**
 * Narrow, additive options the WebUI sends with `POST /api/techstack/analyze`.
 *
 * Kept local to the handler module: the engine contract (`AnalyzeOptions`)
 * already covers these, but the handler is the trust boundary that scrubs
 * untrusted JSON before it reaches the engine — the shape is what crosses the
 * wire, not the engine's internal `online` flag.
 */
export interface AnalyzeRequestOptions {
  readonly model?: string;
  readonly depth?: AnalyzeDepth;
}

function isAnalyzeDepth(value: unknown): value is AnalyzeDepth {
  return typeof value === 'string' && (DEPTH_VALUES as readonly string[]).includes(value);
}

export async function readBoundedUtf8Body(
  req: http.IncomingMessage,
  maxBytes: number,
): Promise<{ ok: true; raw: string } | { ok: false }> {
  const chunks: Buffer[] = [];
  let totalBytes = 0;
  let oversized = false;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8');
    totalBytes += buf.length;
    if (totalBytes > maxBytes) {
      oversized = true;
      chunks.length = 0;
      if (totalBytes > maxBytes * 4) break;
      continue;
    }
    chunks.push(buf);
  }
  return oversized ? { ok: false } : { ok: true, raw: Buffer.concat(chunks).toString('utf8') };
}

/**
 * Read an optional JSON body carrying `AnalyzeRequestOptions`. Anything that
 * is not parseable JSON, exceeds the body limit, or contains the wrong shape
 * degrades to `{}` — the analyze endpoint is idempotent under partial options.
 *
 * Returns `{ ok: false, status?, detail? }` only for the unrecoverable cases
 * (body too large, malformed JSON). The shape decision is reported separately
 * via the helpers below so the caller can give the user a precise reason.
 */
export async function readAnalyzeOptions(
  req: http.IncomingMessage,
): Promise<
  | { ok: true; options: AnalyzeRequestOptions }
  | { ok: false; status: number; error: string; detail?: string }
> {
  const bodyRead = await readBoundedUtf8Body(req, ANALYZE_BODY_LIMIT_BYTES);
  if (!bodyRead.ok) {
    return { ok: false, status: 413, error: 'Request body is too large' };
  }
  const { raw } = bodyRead;
  if (raw.trim() === '') {
    return { ok: true, options: {} };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    return {
      ok: false,
      status: 400,
      error: 'Invalid request body',
      detail: sanitizeApiError(error),
    };
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, status: 400, error: 'Request body must be a JSON object' };
  }
  const obj = parsed as Record<string, unknown>;
  let model: string | undefined;
  let depth: AnalyzeDepth | undefined;
  if (obj.model !== undefined) {
    if (typeof obj.model !== 'string' || obj.model.trim().length === 0 || obj.model.length > 200) {
      return {
        ok: false,
        status: 400,
        error: '`model` must be a non-empty string up to 200 characters',
      };
    }
    model = obj.model.trim();
  }
  if (obj.depth !== undefined) {
    if (!isAnalyzeDepth(obj.depth)) {
      return {
        ok: false,
        status: 400,
        error: `\`depth\` must be one of ${DEPTH_VALUES.join(', ')}`,
      };
    }
    depth = obj.depth;
  }
  return {
    ok: true,
    options: {
      ...(model ? { model } : {}),
      ...(depth ? { depth } : {}),
    },
  };
}
