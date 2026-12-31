import type { ChatEntry } from './session-state';

/** One tick on the prompt rail: the reader's own prompt and the message it starts. */
export interface PromptRailEntry {
  /** The message id; its article is `chat-<key>`. */
  key: string;
  /** Index in the transcript's messages. */
  target: number;
  /** What the tooltip shows; empty when the prompt carried only attachments. */
  preview: string;
}

/** Longest tooltip text; the tooltip itself clamps to a few lines. */
export const PROMPT_PREVIEW_LIMIT = 280;

/** A prompt on one line, cut at `limit` characters with an ellipsis. */
export function promptPreview(text: string, limit = PROMPT_PREVIEW_LIMIT): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  if (!Number.isFinite(limit) || limit <= 0) return '';
  const cap = Math.floor(limit);
  if (flat.length <= cap) return flat;
  if (cap === 1) return '…';
  return `${flat
    .slice(0, cap - 1)
    .replace(/[\uD800-\uDBFF]$/, '')
    .trimEnd()}…`;
}

/** The reader's prompts in transcript order. */
export function promptRailEntries(
  messages: readonly Pick<ChatEntry, 'id' | 'role' | 'text'>[],
): PromptRailEntry[] {
  const entries: PromptRailEntry[] = [];
  messages.forEach((message, index) => {
    if (message.role !== 'user') return;
    entries.push({ key: message.id, target: index, preview: promptPreview(message.text) });
  });
  return entries;
}

/** Whether two rails show the same ticks, so a streamed answer does not rebuild the rail. */
export function sameEntries(
  previous: readonly PromptRailEntry[],
  next: readonly PromptRailEntry[],
): boolean {
  return (
    previous.length === next.length &&
    previous.every(
      (entry, position) =>
        entry.key === next[position]!.key &&
        entry.target === next[position]!.target &&
        entry.preview === next[position]!.preview,
    )
  );
}

/**
 * The prompt being read: the last one whose top is at or above `line` (the reading line near the
 * top of the view). At the end of the conversation it is the newest prompt. -1 above the first.
 */
export function promptAtLine(tops: readonly (number | undefined)[], line: number, atEnd: boolean) {
  if (!tops.length) return -1;
  if (atEnd) return tops.length - 1;
  let found = -1;
  tops.forEach((top, position) => {
    if (top !== undefined && top <= line) found = position;
  });
  return found;
}
