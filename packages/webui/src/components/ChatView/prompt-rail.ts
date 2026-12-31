import type { ChatMessage } from '@/stores';
import type { ChatRow } from './utils';

/** One tick on the prompt rail: the reader's own prompt and the transcript row it starts. */
export interface PromptRailEntry {
  key: string;
  /** The VList row the transcript scrolls to. */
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

/** The reader's prompts in row order; `describe` gives the text their bubble prints. */
export function promptRailEntries(
  rows: readonly ChatRow[],
  describe: (message: ChatMessage) => string,
): PromptRailEntry[] {
  const entries: PromptRailEntry[] = [];
  rows.forEach((row, index) => {
    if (row.kind !== 'user') return;
    entries.push({ key: row.key, target: index, preview: promptPreview(describe(row.message)) });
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
 * The prompt being read: the last one starting at or before `topIndex`, the row at the top of
 * the view. At the end of the conversation it is the newest prompt. -1 above the first.
 */
export function promptAt(
  entries: readonly Pick<PromptRailEntry, 'target'>[],
  topIndex: number,
  atEnd: boolean,
): number {
  if (!entries.length) return -1;
  if (atEnd) return entries.length - 1;
  let found = -1;
  for (let position = 0; position < entries.length; position++) {
    if (entries[position]!.target > topIndex) break;
    found = position;
  }
  return found;
}
