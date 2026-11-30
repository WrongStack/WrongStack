import { splitReferenceMessage } from './composer-resources-model';
import type { ChatMessage } from './engine-state';

/** One tick on the prompt rail: the reader's own prompt and the transcript row it starts. */
export interface PromptRailEntry {
  key: string;
  /** The message index the transcript scrolls to. */
  target: number;
  /** What the tooltip shows; empty when the prompt carried only attachments. */
  preview: string;
}

/** Longest tooltip text; the tooltip itself clamps to a few lines. */
export const PROMPT_PREVIEW_LIMIT = 280;

/** A prompt on one line, cut at `limit` characters with an ellipsis. */
export function promptPreview(text: string, limit = PROMPT_PREVIEW_LIMIT): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > limit ? `${flat.slice(0, limit - 1).trimEnd()}…` : flat;
}

/** The reader's prompts in transcript order, as the transcript prints them (without the file-reference block). */
export function promptRailEntries(messages: readonly ChatMessage[]): PromptRailEntry[] {
  const entries: PromptRailEntry[] = [];
  messages.forEach((message, index) => {
    if (message.role !== 'user') return;
    entries.push({
      key: message.id,
      target: index,
      preview: promptPreview(splitReferenceMessage(message.text).text),
    });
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
 * The prompt being read: the last one starting at or before `topIndex`, the transcript row at
 * the top of the view. At the end of the conversation it is the newest prompt. -1 above the first.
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
