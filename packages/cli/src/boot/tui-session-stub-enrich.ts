/**
 * Stub-summary enrichment for the TUI /resume picker.
 *
 * A session whose process died abruptly (kill, crash, power loss) never runs
 * its close-time summary upsert, so its catalog/index summary is a
 * create-time stub: empty title, tokenTotal 0, lastActivityAt == startedAt.
 * The JSONL transcript itself is intact — only the summary is stale.
 *
 * `enrichStubSummaries` detects those stubs and repairs the picker-facing
 * fields with bounded reads:
 *  - `title`          ← first `user_input` event (head slice)
 *  - `lastUserMessage`← last `user_input` event (tail slice)
 *  - `lastActivityAt` ← transcript file mtime (the real kill time)
 *
 * Everything is best-effort: any read/parse failure returns the original
 * summary untouched, so listing can never break because of enrichment.
 */
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type { SessionSummary } from '@wrongstack/contracts/types';
import { truncate as truncateSafe } from '@wrongstack/primitives';

/** Head/tail slice size for JSONL scans. Large transcripts are common; 256 KiB
 * covers thousands of lines without reading multi-hundred-MB files. */
const SLICE_BYTES = 256 * 1024;
const MAX_TITLE_CHARS = 80;

/**
 * Widest pool `selectPickerSessions` will over-fetch to.
 *
 * The listing itself is cheap (2 ms for a full catalog), so this bounds the
 * ENRICHMENT that follows, not the query: every stub in the pool costs two
 * bounded transcript reads.
 */
const PICKER_POOL_CEILING = 1500;

/**
 * Stub transcripts read at once.
 *
 * Enrichment used to be one flat `Promise.all` over the whole pool. At the old
 * 200-row ceiling that was already 400 concurrent file handles; at this one it
 * would be 3000, which is an EMFILE on Windows rather than a fast picker. The
 * reads are I/O-bound and individually bounded, so a small window saturates the
 * disk without opening the floodgates.
 */
const ENRICH_CONCURRENCY = 16;

/** A summary is a stub when it has no title and no clean end — exactly the
 * shape a killed process leaves behind. */
function isStubSummary(s: SessionSummary): boolean {
  return !s.title && !s.endedAt;
}

/** Resolve `<sessionsDir>/<id>.jsonl`, rejecting ids that escape the store
 * directory (path traversal via crafted shard-relative session ids). Returns
 * undefined instead of throwing so callers treat it as "not enrichable". */
export function containedJsonlPath(sessionsDir: string, id: string): string | undefined {
  const root = path.resolve(sessionsDir);
  const file = path.resolve(root, `${id}.jsonl`);
  if (file !== root && !file.startsWith(root + path.sep)) return undefined;
  return file;
}

/** Strip C0/C1 control characters and ANSI escape sequences from derived
 * display text — transcript content is untrusted picker input. Preserve tabs
 * and line breaks so truncate can normalize them without joining words. */
function stripControlChars(text: string): string {
  // eslint-disable-next-line no-control-regex
  return text.replaceAll(
    /\x1b\[[0-9;?]*[A-Za-z]|\x1b\][^\x07]*(?:\x07|\x1b\\)|[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g,
    '',
  );
}

function truncate(text: string): string {
  const oneLine = stripControlChars(text).replaceAll(/\s+/g, ' ').trim();
  return truncateSafe(oneLine, MAX_TITLE_CHARS);
}

/** Extract displayable text from a user_input event's content. */
function contentToText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((block) =>
        block && typeof block === 'object' && 'text' in block && typeof block.text === 'string'
          ? block.text
          : '',
      )
      .filter(Boolean)
      .join(' ');
  }
  return '';
}

interface UserInputHit {
  ts: string;
  text: string;
}

/** Parse a raw JSONL chunk and return the first and last user_input events. */
function scanUserInputs(chunk: string): {
  first?: UserInputHit | undefined;
  last?: UserInputHit | undefined;
} {
  let first: UserInputHit | undefined;
  let last: UserInputHit | undefined;
  for (const line of chunk.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed.includes('"user_input"')) continue;
    try {
      const event = JSON.parse(trimmed) as { type?: string; ts?: string; content?: unknown };
      if (event.type !== 'user_input' || typeof event.ts !== 'string') continue;
      const text = contentToText(event.content).trim();
      if (!text) continue;
      const hit: UserInputHit = { ts: event.ts, text };
      if (!first) first = hit;
      last = hit;
    } catch {
      // Partial/truncated line at a slice boundary — skip.
    }
  }
  return { first, last };
}

/** Read the first user_input from a bounded head slice. */
async function firstUserInput(file: string): Promise<UserInputHit | undefined> {
  let handle;
  try {
    handle = await fs.open(file, 'r');
    const { size } = await handle.stat();
    const length = Math.min(SLICE_BYTES, size);
    const buffer = Buffer.alloc(length);
    await handle.read(buffer, 0, length, 0);
    // Drop the final (possibly truncated) line when slicing a file larger than SLICE_BYTES.
    const text = buffer.toString('utf8');
    const cutoff = size > SLICE_BYTES ? text.lastIndexOf('\n') : -1;
    return scanUserInputs(cutoff > 0 ? text.slice(0, cutoff) : text).first;
  } catch {
    return undefined;
  } finally {
    await handle?.close().catch(() => undefined);
  }
}

/** Read the last user_input from a bounded tail slice. */
async function lastUserInput(file: string): Promise<UserInputHit | undefined> {
  let handle;
  try {
    handle = await fs.open(file, 'r');
    const { size } = await handle.stat();
    const start = Math.max(0, size - SLICE_BYTES);
    const length = size - start;
    const buffer = Buffer.alloc(length);
    await handle.read(buffer, 0, length, start);
    const text = buffer.toString('utf8');
    // Drop the leading (possibly truncated) line when slicing past byte 0.
    const from = start > 0 ? text.indexOf('\n') : -1;
    return scanUserInputs(from >= 0 ? text.slice(from + 1) : text).last;
  } catch {
    return undefined;
  } finally {
    await handle?.close().catch(() => undefined);
  }
}

/** Effective recency of a summary — the same COALESCE order the store uses. */
function effectiveLastActivity(s: SessionSummary): string {
  return s.lastActivityAt ?? s.endedAt ?? s.startedAt ?? '';
}

/**
 * Did anything actually happen in this session?
 *
 * Every launch opens a session, and most of them are abandoned before a single
 * prompt — so the raw store listing is mostly empty shells, and the ones worth
 * resuming are pushed off the end of the window by them.
 *
 * The test is deliberately a union rather than `messageCount > 0`: a killed
 * process never writes its close-time summary, so a session with a full
 * transcript can still report zero counts. `enrichStubSummaries` recovers its
 * title/lastUserMessage from real `user_input` events in the journal, and those
 * derived fields are the only evidence such a session has. Requiring the
 * counter alone would hide exactly the crashed sessions a user most wants back.
 */
function hasActivity(s: SessionSummary): boolean {
  return (
    (s.messageCount ?? 0) > 0 ||
    (s.iterationCount ?? 0) > 0 ||
    (s.toolCallCount ?? 0) > 0 ||
    (s.tokenTotal ?? 0) > 0 ||
    Boolean(s.title?.trim()) ||
    Boolean(s.lastUserMessage?.trim())
  );
}

/**
 * Build the /resume picker list from an over-fetched store pool.
 *
 * Enrichment can *raise* a stub's lastActivityAt to its real kill time, so
 * ordering must happen after enrichment — otherwise stale-ordered stubs crowd
 * richer sessions out of the top-N window. Fetch a pool ~3x the requested
 * limit, enrich, drop the empties, re-sort most-recent-first (store COALESCE
 * order), slice.
 *
 * Order matters twice over: the empties are dropped AFTER enrichment (which is
 * what gives a crashed session its evidence of activity) and BEFORE the slice
 * (so the picker still fills up to `limit` with real sessions instead of
 * returning a short list full of holes).
 */
export async function selectPickerSessions(
  storeList: (limit: number) => Promise<SessionSummary[]>,
  sessionsDir: string,
  limit: number,
): Promise<SessionSummary[]> {
  // Over-fetch 3x so the empties dropped below don't shrink the result, but
  // never fetch FEWER rows than were asked for: the ceiling used to be a flat
  // `Math.min(200, …)`, which silently clamped the pool below `limit` as soon
  // as the picker asked for more than 200 — so raising the picker's own limit
  // did nothing. Measured, the fetch is not what costs: `list(1000)` over a
  // 219-session catalog returns in 2 ms.
  const poolSize = Math.max(limit, Math.min(PICKER_POOL_CEILING, limit * 3));
  const enriched = await enrichStubSummaries(await storeList(poolSize), sessionsDir);
  return enriched
    .filter(hasActivity)
    .sort((a, b) => effectiveLastActivity(b).localeCompare(effectiveLastActivity(a)))
    .slice(0, limit);
}

/**
 * Return picker-ready copies of `summaries`, with stub entries enriched from
 * their JSONL transcripts. Non-stub entries pass through untouched.
 */
export async function enrichStubSummaries(
  summaries: SessionSummary[],
  sessionsDir: string,
): Promise<SessionSummary[]> {
  const out = [...summaries];
  // Only stubs cost anything; a healthy corpus has none, so the common path
  // does no I/O at all and never enters the worker loop below.
  const pending = summaries.reduce<number[]>((indexes, summary, index) => {
    if (isStubSummary(summary)) indexes.push(index);
    return indexes;
  }, []);
  if (pending.length === 0) return out;

  // Bounded fan-out: `ENRICH_CONCURRENCY` workers pulling from one cursor.
  let cursor = 0;
  const worker = async (): Promise<void> => {
    for (;;) {
      const slot = cursor++;
      if (slot >= pending.length) return;
      const index = pending[slot] as number;
      const summary = out[index] as SessionSummary;
      // Crafted shard-relative ids must not escape the sessions directory.
      const file = containedJsonlPath(sessionsDir, summary.id);
      if (!file) continue;
      try {
        const stat = await fs.stat(file);
        const [first, last] = await Promise.all([firstUserInput(file), lastUserInput(file)]);
        const title = truncate(first?.text ?? '');
        out[index] = {
          ...summary,
          ...(title ? { title } : {}),
          ...(last ? { lastUserMessage: truncate(last.text) } : {}),
          lastActivityAt: stat.mtime.toISOString(),
        };
      } catch {
        // Best-effort: an unreadable transcript leaves the summary untouched.
      }
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(ENRICH_CONCURRENCY, pending.length) }, () => worker()),
  );
  return out;
}
