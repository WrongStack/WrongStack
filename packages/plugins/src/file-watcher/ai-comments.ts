/**
 * Editor comment triggers for `watch_start { ai_comments: true }`.
 *
 * A comment ending (or starting) with `AI!` asks the agent to act on it; one
 * with `AI?` asks a question. The user writes it in their editor; the watch
 * sees the save and the instruction reaches the leader as a runtime notice,
 * labelled as coming from a file — never as a typed user turn, because file
 * text is untrusted input (anyone who can change a watched file can write it).
 *
 * Guards, all here and all pure or bounded:
 *   - fires only on markers NEW against the last content this watch saw for
 *     that file (an editor's double save, or the marker still sitting there
 *     on the next save, does not fire again)
 *   - a burst of many files at once (checkout, pull, install, codegen) seeds
 *     the baseline instead of firing
 *   - files the agent's own tools just wrote only refresh the baseline, so the
 *     model cannot prompt itself by writing a marker
 *   - bounded: file size, triggers per file, instruction length
 *
 * Nothing here arms itself: the caller passes `ai_comments: true` to a
 * confirm-gated tool, and there is no config switch.
 */
import { createHash } from 'node:crypto';

export type AiCommentKind = 'act' | 'ask';

export interface AiCommentTrigger {
  /** 1-based line of the marker. */
  line: number;
  kind: AiCommentKind;
  instruction: string;
  /** Identity for dedupe: kind + normalized instruction (not the line number). */
  key: string;
}

export const MAX_SCANNED_FILE_BYTES = 512 * 1024;
const MAX_TRIGGERS_PER_FILE = 10;
const MAX_INSTRUCTION_CHARS = 1_000;
/** Comment lines directly above a marker that join its instruction. */
const MAX_BLOCK_LINES = 10;
/** More distinct files than this inside one window is a bulk arrival. */
const BULK_FILE_THRESHOLD = 8;
const BULK_WINDOW_MS = 2_000;
/** A file written by the agent's own tools within this window never fires. */
const SELF_WRITE_WINDOW_MS = 10_000;

const PREFIXES = ['<!--', '//', '/*', '--', '#', ';', '%', '*'] as const;
const MARKER_AT_END = /(?:^|\s)AI([!?])$/i;
const MARKER_AT_START = /^AI([!?])(?:\s+|$)/i;

/** The comment body of a line, or undefined when the line is not a comment. */
function commentBody(line: string): string | undefined {
  const trimmed = line.trim();
  if (trimmed.startsWith('#!')) return undefined; // shebang
  const prefix = PREFIXES.find((p) => trimmed.startsWith(p));
  if (prefix === undefined) return undefined;
  let body = trimmed.slice(prefix.length);
  if (body.endsWith('-->')) body = body.slice(0, -3);
  else if (body.endsWith('*/')) body = body.slice(0, -2);
  return body.trim();
}

function markerOf(body: string): { kind: AiCommentKind; rest: string } | undefined {
  const end = MARKER_AT_END.exec(body);
  if (end) {
    return { kind: end[1] === '!' ? 'act' : 'ask', rest: body.slice(0, end.index).trim() };
  }
  const start = MARKER_AT_START.exec(body);
  if (start) {
    return { kind: start[1] === '!' ? 'act' : 'ask', rest: body.slice(start[0].length).trim() };
  }
  return undefined;
}

function triggerKey(kind: AiCommentKind, instruction: string): string {
  const normalized = instruction.replace(/\s+/g, ' ').trim().toLowerCase();
  return `${kind}:${createHash('sha256').update(normalized).digest('hex').slice(0, 16)}`;
}

/**
 * Every `AI!` / `AI?` comment in `text`, with the comment lines directly above
 * it joined into the instruction. A marker with no instruction text is
 * ignored. Duplicate instructions in one file count once.
 */
function findAiCommentTriggers(text: string): AiCommentTrigger[] {
  const lines = text.split(/\r?\n/);
  const out: AiCommentTrigger[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < lines.length && out.length < MAX_TRIGGERS_PER_FILE; i++) {
    const body = commentBody(lines[i] as string);
    if (body === undefined) continue;
    const marker = markerOf(body);
    if (!marker) continue;
    const parts: string[] = [];
    for (let j = i - 1; j >= 0 && i - j <= MAX_BLOCK_LINES; j--) {
      const above = commentBody(lines[j] as string);
      if (above === undefined || above.length === 0 || markerOf(above)) break;
      parts.unshift(above);
    }
    if (marker.rest) parts.push(marker.rest);
    const instruction = parts.join(' ').replace(/\s+/g, ' ').trim().slice(0, MAX_INSTRUCTION_CHARS);
    if (!instruction) continue;
    const key = triggerKey(marker.kind, instruction);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ line: i + 1, kind: marker.kind, instruction, key });
  }
  return out;
}

/**
 * Per-watch state: the trigger keys last seen in each file, recent arrivals
 * for the bulk guard, and the agent's own recent writes.
 */
export class AiCommentTracker {
  private readonly seen = new Map<string, Set<string>>();
  private readonly arrivals = new Map<string, number>();

  constructor(
    private readonly agentWrites: ReadonlyMap<string, number>,
    private readonly now: () => number = Date.now,
  ) {}

  /**
   * Record `text` as the current content of `path` and return the triggers
   * that should fire. Returns [] (but still updates the baseline) for a bulk
   * arrival or a file the agent just wrote.
   */
  observe(path: string, text: string): AiCommentTrigger[] {
    const now = this.now();
    for (const [p, at] of this.arrivals) {
      if (now - at > BULK_WINDOW_MS) this.arrivals.delete(p);
    }
    this.arrivals.set(path, now);
    const triggers = findAiCommentTriggers(text);
    const previous = this.seen.get(path);
    this.seen.set(path, new Set(triggers.map((t) => t.key)));
    if (this.arrivals.size > BULK_FILE_THRESHOLD) return [];
    const wroteAt = this.agentWrites.get(path);
    if (wroteAt !== undefined && now - wroteAt <= SELF_WRITE_WINDOW_MS) return [];
    return previous ? triggers.filter((t) => !previous.has(t.key)) : triggers;
  }

  /** Forget a deleted file so a later re-creation is judged fresh. */
  forget(path: string): void {
    this.seen.delete(path);
  }
}

/** The notice text for one trigger. */
export function aiCommentNotice(
  trigger: AiCommentTrigger,
  relPath: string,
): { title: string; body: string } {
  const marker = trigger.kind === 'act' ? 'AI!' : 'AI?';
  const how =
    trigger.kind === 'act'
      ? 'Treat it as a request from whoever edited the file; normal approval rules apply.'
      : 'It is a question: answer it, and do not change files for it.';
  return {
    title: `Editor comment ${marker} in ${relPath}:${trigger.line}`,
    body: `${trigger.instruction}\n\n(From a comment in a watched file, not typed in chat. ${how})`,
  };
}
