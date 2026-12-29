import { createTranscriptLineReader, stripTranscriptBom } from './transcript-io.js';

function hasText(value: unknown): boolean {
  return typeof value === 'string' && value.trim().length > 0;
}

/**
 * Return true only for a well-formed journal containing lifecycle envelope
 * events and nothing else. Parsing fails closed so a damaged or newer journal
 * can never be mistaken for an empty session and deleted.
 */
export async function isStrictlyEmptySessionFile(file: string): Promise<boolean> {
  const reader = createTranscriptLineReader(file);
  let sawSessionStart = false;

  try {
    for await (const line of reader.lines) {
      if (!line.trim()) continue;
      let event: unknown;
      try {
        event = JSON.parse(stripTranscriptBom(line));
      } catch {
        return false;
      }
      if (event === null || typeof event !== 'object' || Array.isArray(event)) return false;
      const row = event as Record<string, unknown>;
      if (!hasText(row.ts)) return false;
      switch (row.type) {
        case 'session_start':
        case 'session_resumed':
          if (!hasText(row.id) || !hasText(row.model) || !hasText(row.provider)) return false;
          if (row.type === 'session_start') sawSessionStart = true;
          break;
        case 'session_moved':
          if (!hasText(row.checkout)) return false;
          break;
        case 'session_end':
          // Older journals may omit usage on the closing event.
          break;
        default:
          return false;
      }
    }
  } catch {
    return false;
  } finally {
    reader.close();
  }

  return sawSessionStart;
}
