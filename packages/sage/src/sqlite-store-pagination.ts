import type { MemoryEntry } from '@wrongstack/contracts/types';

/**
 * Escape GLOB metacharacters (`*`, `?`, `[`, `]`) so a path fragment is treated
 * literally inside a GLOB pattern.
 */
export function escapeGlobPattern(value: string): string {
  return value.replace(/[*?[\]]/g, (ch) => `[${ch}]`);
}

/** Escape `%`, `_`, and `\` so a user query is treated literally inside LIKE. */
export function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

export interface PageCursor {
  updatedAt: string;
  id: string;
}

export function formatLegacyEntry(entry: MemoryEntry): string {
  const tags = entry.tags?.length ? ` ${entry.tags.map((tag) => `#${tag}`).join(' ')}` : '';
  const type = entry.type ? ` [${entry.type}${entry.priority ? `|${entry.priority}` : ''}]` : '';
  return `- [${entry.ts}]${type} ${entry.text}${tags}`;
}

export { decodePageCursor } from './shared/pagination.js';
