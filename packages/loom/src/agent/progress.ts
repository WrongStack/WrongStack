/**
 * Turn a headless child's stream-json line into the short, human-readable
 * progress lines a run view shows while an agent node is still running.
 *
 * The raw stream contains token deltas and full tool payloads; only complete
 * assistant/user message blocks (text, tool use, tool result) and the final
 * result are worth forwarding. Everything is capped so a large tool input or
 * output cannot dominate a frame or the snapshot.
 */

export type ProgressKind = 'text' | 'tool' | 'tool_result' | 'result' | 'system';

export interface ProgressSummary {
  kind: ProgressKind;
  text: string;
  name?: string | undefined;
  ok?: boolean | undefined;
}

const MAX_TEXT = 400;
const MAX_TOOL_INPUT = 240;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function cap(text: string, max: number): string {
  const clean = text.trim();
  if (clean.length <= max) return clean;
  const last = clean.charCodeAt(max - 2);
  return `${clean.slice(0, last >= 0xd800 && last <= 0xdbff ? max - 2 : max - 1)}…`;
}

function jsonText(value: unknown): string {
  if (value === undefined) return '';
  if (typeof value === 'string') return cap(value, MAX_TOOL_INPUT);
  try {
    return cap(JSON.stringify(value), MAX_TOOL_INPUT);
  } catch {
    return '';
  }
}

function contentText(value: unknown): string {
  if (typeof value === 'string') return cap(value, MAX_TEXT);
  if (!Array.isArray(value)) return '';
  const parts: string[] = [];
  for (const block of value) {
    if (isRecord(block) && typeof block['text'] === 'string') parts.push(block['text']);
  }
  return cap(parts.join(' '), MAX_TEXT);
}

/** Summaries for one stream-json line; empty for deltas and unknown shapes. */
export function summarizeProgress(event: Record<string, unknown>): ProgressSummary[] {
  const type = typeof event['type'] === 'string' ? event['type'] : '';
  const message = isRecord(event['message']) ? event['message'] : undefined;
  const content = message && Array.isArray(message['content']) ? message['content'] : [];
  const out: ProgressSummary[] = [];
  for (const block of content) {
    if (!isRecord(block)) continue;
    const blockType = block['type'];
    if (blockType === 'text' && typeof block['text'] === 'string' && block['text'].trim()) {
      out.push({ kind: 'text', text: cap(block['text'], MAX_TEXT) });
    } else if (blockType === 'tool_use' && typeof block['name'] === 'string') {
      out.push({
        kind: 'tool',
        name: block['name'],
        text: jsonText(block['input']),
      });
    } else if (blockType === 'tool_result') {
      out.push({
        kind: 'tool_result',
        ok: block['is_error'] !== true,
        text: contentText(block['content']),
      });
    }
  }
  if (out.length === 0) {
    if (type === 'result') {
      out.push({
        kind: 'result',
        text: typeof event['status'] === 'string' ? cap(event['status'], 80) : 'result',
      });
    } else if (type === 'system') {
      const subtype = typeof event['subtype'] === 'string' ? event['subtype'] : '';
      const model = typeof event['model'] === 'string' ? event['model'] : '';
      out.push({
        kind: 'system',
        text: cap([subtype, model].filter(Boolean).join(' '), 120) || 'system',
      });
    }
  }
  return out;
}
